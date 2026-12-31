import { DurableObject, exports } from "cloudflare:workers";
import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";
import { timestampFromMs, timestampMs } from "@bufbuild/protobuf/wkt";
import {
  FromServerSchema,
  MoveProgress,
  type MoveReport,
  type PeopleReport,
  type Proof,
  ToServerSchema,
  UpdateState,
} from "@moneymap/contract/cloud";
import { and, eq } from "drizzle-orm";
import { LASTS_SECONDS, publicKeys, signMoveToken } from "./accessTokens";
import { openDatabase } from "./db";
import { households } from "./db/schema";
import { newPairingCode } from "./pairingCode";
import {
  type AssignedTunnel,
  assignTunnel,
  isUnder,
  removeTunnel,
  type TunnelSettings,
  tunnelSettings,
} from "./tunnels";

const ONLINE_MS = 75_000;
const CODE_LASTS_MS = 10 * 60_000;
const CODE_REUSED_MS = 5 * 60_000;
const RETRY_MS = 60_000;
// How often a tunnel that's left over while tunnels are off is looked at, in case they're on again.
const TUNNELS_OFF_RETRY_MS = 24 * 60 * 60_000;
// Looking for the newest version takes a server a few seconds.
const UPDATE_ANSWER_MS = 60_000;
// How long a server that's updating can be offline: installing, up to 5 minutes for the new version to work, and going
// back to the old one if it doesn't.
const UPDATE_RESTART_MS = 15 * 60_000;
// Home servers accept tokens a minute longer than they last.
const MEMBER_CHANGE_LASTS_MS = (LASTS_SECONDS + 2 * 60) * 1000;
const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_TEXT = 200;

export interface PairedHousehold {
  id: string;
  currency: string;
  // As in AssignedHousehold. Kept with the rest, because older versions of this Worker send what's kept.
  timeZone: "UTC";
}

const inUTC = (household: PairedHousehold): PairedHousehold => ({
  ...household,
  timeZone: "UTC",
});

interface MemberChange {
  userId: string;
  changedAt: number;
  // Missing from records that are older than it.
  removed?: boolean;
}

// The id of each person's identity, by the person's id. In hexadecimal, to compare them.
export type KnownPeople = ReadonlyMap<string, string>;
type KnownSince = ReadonlyMap<string, { identityId: string; since: number }>;

const laterOf = (...known: (KnownSince | undefined)[]): KnownSince => {
  const latest = new Map<string, { identityId: string; since: number }>();
  for (const [userId, one] of known.flatMap((people) => [...(people ?? [])])) {
    if (one.since >= (latest.get(userId)?.since ?? 0)) latest.set(userId, one);
  }
  return latest;
};

const idsOf = (known: KnownSince): KnownPeople =>
  new Map([...known].map(([userId, { identityId }]) => [userId, identityId]));

// Once it's handed over, the move can't be cancelled any more.
interface MoveOut {
  id: string;
  to: string;
  label: string;
  isHandedOver: boolean;
}

interface MoveIn {
  id: string;
  household: PairedHousehold;
  from: string;
  label: string;
  progress: MoveProgress;
  // It has the records, or goes without them.
  isReady: boolean;
  isHandedOver: boolean;
}

interface Update {
  latestVersion: string;
  state: UpdateState;
}

interface Saved {
  serverId: string;
  computerName: string;
  version: string;
  channelKey: Uint8Array;
  canMove: boolean;
  protocol: number;
  canUpdate: boolean;
  update: Update;
  // Until the server answers.
  updateRequestedAt: number;
  address: string;
  lastSeenAt: number;
  // One of these becomes household once the database has it too.
  reservations: PairedHousehold[];
  household: PairedHousehold;
  tunnel: AssignedTunnel;
  // Saved before household's tunnel is made, because making it can stop halfway.
  mayHaveTunnel: boolean;
  code: { code: string; expiresAt: number };
  memberChanges: MemberChange[];
  // Whom it lets in, once it says.
  people: KnownSince;
  // With the newest identity that any of the household's servers knew of each person.
  latestPeople: KnownSince;
  movingOut: MoveOut;
  movingIn: MoveIn;
  // Of the move that brought household here.
  moveId: string;
  // The households whose tunnels are still to be removed.
  unusedTunnels: string[];
}

// Kept with each WebSocket, because the object is unloaded from memory while nothing happens.
// tokenKeys is the list it was last sent.
type Connection = { nonce: Uint8Array } | { provedAt: number; tokenKeys?: string };

export interface ServerInfo {
  isOnline: boolean;
  isPaired: boolean;
  computerName: string;
  version: string;
  // What apps encrypt to. Empty if the server is too old to have one.
  channelKey: Uint8Array;
  // False if the server is too old to copy records from or to.
  canMove: boolean;
  // As in HomeServer.protocol.
  protocol: number;
  // False if the server can't update itself.
  canUpdate: boolean;
  latestVersion: string;
  updateState: UpdateState;
  lastSeenAt: number;
  // An https or loopback http URL, or "" if the server has none.
  address: string;
  // Whom it lets in, or if it hasn't said, whom the household's last server did. Without replacedPeople. Undefined if
  // neither checks people's devices.
  people: KnownPeople | undefined;
  // Those whose identity it only still knows because its records are from an older backup. They've replaced it since.
  replacedPeople: KnownPeople;
  // False if it lets in anyone with an access token, as far as it said.
  checksPeople: boolean;
  movingOut: MoveOut | undefined;
  movingIn: MoveIn | undefined;
}

// Holds the WebSocket of one home server, and what the cloud knows about that server. It's named by the server's id.
export class HomeServer extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answers without loading the object, which keeps servers that stay connected free.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.#forgetTimeZones();
    // A server that has stayed connected since before the cloud kept these has to say them again.
    if (this.#get("protocol") === undefined) {
      for (const socket of this.#provedSockets()) socket.close(1012, "prove who you are again");
    }
  }

  #get<K extends keyof Saved>(key: K): Saved[K] | undefined {
    return this.ctx.storage.kv.get<Saved[K]>(key);
  }
  #put<K extends keyof Saved>(key: K, value: Saved[K]) {
    this.ctx.storage.kv.put(key, value);
  }

  // Older versions of this Worker kept the households' own.
  #forgetTimeZones() {
    const hasOwnTimeZone = ({ timeZone }: PairedHousehold) => timeZone !== "UTC";
    const household = this.#get("household");
    if (household && hasOwnTimeZone(household)) this.#put("household", inUTC(household));
    const movingIn = this.#get("movingIn");
    if (movingIn && hasOwnTimeZone(movingIn.household)) {
      this.#put("movingIn", { ...movingIn, household: inUTC(movingIn.household) });
    }
    const reservations = this.#get("reservations");
    if (reservations?.some(hasOwnTimeZone)) {
      this.#put("reservations", reservations.map(inUTC));
    }
  }

  // Only for WebSockets, which can't be passed back from the other methods.
  override fetch(request: Request): Response {
    const serverId = new URL(request.url).pathname.split("/").at(-1) ?? "";
    const { 0: client, 1: server } = new WebSocketPair();
    const nonce = crypto.getRandomValues(new Uint8Array(32));
    this.ctx.acceptWebSocket(server, [serverId]);
    server.serializeAttachment({ nonce } satisfies Connection);
    this.#send(server, { case: "challenge", value: { nonce } });
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    // What was sent before a connection was replaced can still arrive after it.
    if (socket.readyState !== WebSocket.OPEN) return;
    if (typeof data === "string" || data.byteLength > MAX_MESSAGE_BYTES) {
      socket.close(1003, "not a FromServer");
      return;
    }
    const connection = socket.deserializeAttachment() as Connection;
    let message: ReturnType<typeof readMessage>;
    try {
      message = readMessage(data);
    } catch {
      socket.close(1003, "not a FromServer");
      return;
    }
    if ("nonce" in connection) {
      const [serverId = ""] = this.ctx.getTags(socket);
      if (
        message.case !== "proof" ||
        !(await isProof(this.env.APP_ORIGIN, serverId, connection.nonce, message.value))
      ) {
        socket.close(1008, "prove who you are first");
      } else if (socket.readyState === WebSocket.OPEN) {
        await this.#proved(socket, serverId, message.value);
      }
      return;
    }
    switch (message.case) {
      case "address":
        if (isAddress(message.value.url)) this.#put("address", message.value.url);
        break;
      case "pairingCodeRequest":
        await this.#sendPairingCode(socket);
        break;
      case "moveSourceRequest":
        await this.#sendMoveSource(socket);
        break;
      case "moveReport":
        await this.#moveReported(message.value);
        break;
      case "updateReport":
        this.#put("update", {
          latestVersion: message.value.latestVersion.slice(0, MAX_TEXT),
          state: message.value.state,
        });
        this.#forget("updateRequestedAt");
        break;
      case "peopleReport":
        this.#peopleReported(message.value);
        break;
    }
  }

  override async webSocketClose(socket: WebSocket) {
    await this.#disconnected(socket);
  }
  override async webSocketError(socket: WebSocket) {
    await this.#disconnected(socket);
  }

  async #disconnected(socket: WebSocket) {
    this.#rememberLastSeen(socket);
    await this.#eraseIfUnused();
  }

  // The cloud keeps nothing about a computer that's offline and has no household. The computer says who it is again when it
  // connects, and only its pairing code will be a new one.
  async #eraseIfUnused() {
    if (this.#get("unusedTunnels")?.length) {
      if ((await this.ctx.storage.getAlarm()) !== null) return;
      const delay = tunnelSettings(this.env) ? 0 : TUNNELS_OFF_RETRY_MS;
      await this.ctx.storage.setAlarm(Date.now() + delay);
      return;
    }
    if (this.#socket() || this.#get("household") || this.#get("movingIn")) return;
    if (this.#get("reservations")?.length) return;
    // One that was asleep can still have its connection, and has to prove again who it is.
    for (const socket of this.#provedSockets()) socket.close(1012, "prove who you are again");
    await this.ctx.storage.deleteAll();
  }

  async #proved(socket: WebSocket, serverId: string, proof: Proof) {
    for (const other of this.ctx.getWebSockets()) {
      if (other !== socket) other.close(1008, "replaced by a newer connection");
    }
    const now = Date.now();
    socket.serializeAttachment({ provedAt: now } satisfies Connection);
    this.#put("serverId", serverId);
    this.#put("computerName", proof.computerName.slice(0, MAX_TEXT));
    this.#put("version", proof.version.slice(0, MAX_TEXT));
    this.#put("channelKey", proof.channelKey);
    this.#put("canMove", proof.canMove);
    this.#put("protocol", proof.protocol);
    this.#put("canUpdate", proof.canUpdate);
    if (!proof.canUpdate) this.#forget("update");
    this.#put("lastSeenAt", now);
    // It hasn't said yet where it can be reached since it started.
    this.#put("address", "");
    this.#sendAssignment();
    await this.#assignTunnelIfNeeded();
  }

  #sendAssignment() {
    const household = this.#get("household");
    const movingIn = this.#get("movingIn");
    const movingOut = this.#get("movingOut");
    const tunnel = this.#get("tunnel");
    const settings = tunnelSettings(this.env);
    this.#broadcast({
      case: "assignment",
      value: {
        tokenKeys: publicKeys(this.env),
        ...(household && { household }),
        memberChanges: this.#memberChanges().map(({ userId, changedAt, removed = false }) => ({
          userId,
          changedAt: timestampFromMs(changedAt),
          removed,
        })),
        ...(movingOut && { movingOut: { moveId: movingOut.id } }),
        ...(movingIn && { movingIn: movingIn.household }),
        moveId: movingIn?.id ?? this.#get("moveId") ?? "",
        ...(household && tunnel && settings && isUnder(tunnel.hostname, settings) && { tunnel }),
      },
    });
    const tokenKeys = this.#tokenKeys();
    for (const socket of this.#provedSockets()) {
      const connection = socket.deserializeAttachment() as Connection;
      socket.serializeAttachment({ ...connection, tokenKeys } satisfies Connection);
    }
  }

  async #sendPairingCode(socket: WebSocket) {
    if (this.#get("household") || this.#get("movingIn")) return;
    const serverId = this.#get("serverId");
    if (!serverId) return;
    let current = this.#get("code");
    if (!current || current.expiresAt - Date.now() < CODE_REUSED_MS || !(await isStillOurs())) {
      const expiresAt = Date.now() + CODE_LASTS_MS;
      let code: string;
      do code = newPairingCode();
      while (!(await exports.PairingCode.getByName(code).claim(serverId, expiresAt)));
      // It may have been erased meanwhile, and nothing would erase this code.
      if (socket.readyState !== WebSocket.OPEN) return;
      const old = current;
      current = { code, expiresAt };
      this.#put("code", current);
      if (old && (await exports.PairingCode.getByName(old.code).serverId()) === serverId) {
        await exports.PairingCode.getByName(old.code).take();
      }
    }
    const { code, expiresAt } = current;
    this.#send(socket, {
      case: "pairingCode",
      value: { code, expiresAt: timestampFromMs(expiresAt) },
    });

    // Someone may have used it to try to create a household, which failed.
    async function isStillOurs() {
      return (
        !!current && (await exports.PairingCode.getByName(current.code).serverId()) === serverId
      );
    }
  }

  // The key is missing from records that are older than it. Removing a tunnel that was never made does no harm.
  #mayHaveTunnel = () =>
    !!this.#get("mayHaveTunnel") || !!this.#get("tunnel") || !!tunnelSettings(this.env);

  #needsTunnel(settings: TunnelSettings) {
    const tunnel = this.#get("tunnel");
    return !!this.#get("household") && !(tunnel && isUnder(tunnel.hostname, settings));
  }

  async #assignTunnelIfNeeded() {
    const settings = tunnelSettings(this.env);
    if (settings && this.#needsTunnel(settings)) await this.ctx.storage.setAlarm(Date.now());
  }

  // Finishing a move and creating or removing a tunnel take a few calls that can fail.
  override async alarm() {
    const settings = tunnelSettings(this.env);
    // Apart, so that an old tunnel that can't be removed doesn't keep the next household from getting one.
    const results = await Promise.allSettled([
      this.#finishMove(settings),
      ...(settings ? [this.#assignTunnel(settings), this.#removeUnusedTunnels(settings)] : []),
    ]);
    const errors = results.flatMap((result) => (result.status === "rejected" ? result.reason : []));
    if (!errors.length) {
      await this.#eraseIfUnused();
      return;
    }
    console.error("finishing a move or setting up tunnels", ...errors);
    // Throwing would have it tried again only a few times:
    // https://developers.cloudflare.com/durable-objects/api/alarms/
    await this.ctx.storage.setAlarm(Date.now() + RETRY_MS);
  }

  async #assignTunnel(settings: TunnelSettings) {
    const household = this.#get("household");
    if (!household || !this.#needsTunnel(settings)) return;
    this.#put("mayHaveTunnel", true);
    const tunnel = await assignTunnel(settings, household.id);
    // It may have been released meanwhile, which has the tunnel removed next.
    if (this.#get("household")?.id !== household.id) return;
    this.#put("tunnel", tunnel);
    this.#sendAssignment();
  }

  async #removeUnusedTunnels(settings: TunnelSettings) {
    for (const householdId of this.#get("unusedTunnels") ?? []) {
      await removeTunnel(settings, householdId);
      const others = this.#get("unusedTunnels")?.filter((id) => id !== householdId) ?? [];
      this.#put("unusedTunnels", others);
    }
  }

  // The first of two steps, so that a household is never told to a server unless the database has it. Earlier
  // reservations are kept, because the database may have one of those: it allows only one household per server.
  reserve(household: PairedHousehold): boolean {
    if (this.#get("household") || this.#get("movingIn") || !this.#socket()) return false;
    this.#put("reservations", [...(this.#get("reservations") ?? []), household]);
    return true;
  }

  // Called before each access token is given out. False if this server is for another household.
  async confirm(householdId: string): Promise<boolean> {
    const household = this.#get("household");
    if (household) {
      if (household.id !== householdId) return false;
      this.#sendNewTokenKeys();
      return true;
    }
    const reserved = this.#get("reservations")?.find(({ id }) => id === householdId);
    if (!reserved) return false;
    this.#put("household", reserved);
    this.ctx.storage.kv.delete("reservations");
    this.ctx.storage.kv.delete("code");
    this.#sendAssignment();
    await this.#assignTunnelIfNeeded();
    return true;
  }

  // Call it before the database transaction with the change ends, and after its update.
  memberChanged(householdId: string, userId: string, { removed } = { removed: false }) {
    if (!this.#isFor(householdId)) return;
    const others = this.#memberChanges().filter((change) => change.userId !== userId);
    this.#put("memberChanges", [...others, { userId, changedAt: Date.now(), removed }]);
    this.#sendAssignment();
  }

  // A server that's offline for long still has to forget people who were removed meanwhile.
  #memberChanges = () =>
    (this.#get("memberChanges") ?? []).filter(
      ({ changedAt, removed }) => removed || Date.now() - changedAt < MEMBER_CHANGE_LASTS_MS,
    );

  #peopleReported({ householdId, people }: PeopleReport) {
    if (this.#get("household")?.id !== householdId) return;
    const reported = new Map(
      people.map(({ userId, identityId, knownSince }) => {
        const since = knownSince ? timestampMs(knownSince) : 0;
        return [userId, { identityId: identityId.toHex(), since }];
      }),
    );
    this.#put("people", reported);
    this.#put("latestPeople", laterOf(this.#get("latestPeople"), reported));
  }

  #people(): Pick<ServerInfo, "people" | "replacedPeople"> {
    const saved = this.#get("latestPeople");
    const latestPeople = saved && idsOf(saved);
    const known = [...idsOf(this.#get("people") ?? saved ?? new Map())];
    const isLatest = ([userId, identityId]: (typeof known)[number]) =>
      latestPeople?.get(userId) === identityId;
    return {
      people: latestPeople && new Map(known.filter(isLatest)),
      replacedPeople: new Map(known.filter((one) => !isLatest(one))),
    };
  }

  // The household was deleted, or moved to another server, which then replaces its tunnel. This server keeps its records,
  // and can be paired again.
  async release(householdId: string, { hasMoved } = { hasMoved: false }) {
    const movingIn = this.#get("movingIn");
    if (movingIn?.household.id === householdId) {
      const oldServer = exports.HomeServer.getByName(movingIn.from);
      if ((await oldServer.leftFor(householdId)).mayHaveTunnel) this.#put("mayHaveTunnel", true);
      // Once this forgets the move, nothing else would release the old server.
      await oldServer.release(householdId, { hasMoved: true });
    }
    const reservations = this.#get("reservations")?.filter(({ id }) => id !== householdId);
    if (reservations) this.#put("reservations", reservations);
    if (this.#isFor(householdId)) {
      if (!hasMoved && this.#mayHaveTunnel()) {
        this.#put("unusedTunnels", [...(this.#get("unusedTunnels") ?? []), householdId]);
        await this.ctx.storage.setAlarm(Date.now());
      }
      this.#forget("household", "tunnel", "mayHaveTunnel", "memberChanges");
      this.#forget("people", "latestPeople", "movingOut", "movingIn", "moveId");
      this.#sendAssignment();
    }
    await this.#eraseIfUnused();
  }

  // Also while it's only reserved or a move to this server finishes, because the database may already name this server.
  #isFor = (householdId: string) =>
    [
      this.#get("household"),
      this.#get("movingIn")?.household,
      ...(this.#get("reservations") ?? []),
    ].some((household) => household?.id === householdId);

  #forget(...keys: (keyof Saved)[]) {
    for (const key of keys) this.ctx.storage.kv.delete(key);
  }

  // Moving a household takes calls to the old server's object and to the new one's. The old one decides whether a move is
  // still on, so that finishing and cancelling at the same moment can't both happen.

  // On the old server. Null if the household is moving already.
  startMovingOut(householdId: string, move: Omit<MoveOut, "isHandedOver">): PairedHousehold | null {
    const household = this.#get("household");
    if (household?.id !== householdId || this.#get("movingOut")) return null;
    this.#put("movingOut", { ...move, isHandedOver: false });
    this.#sendAssignment();
    return household;
  }

  // On the old server. False if it's too late.
  stopMovingOut(moveId: string): boolean {
    const move = this.#get("movingOut");
    if (move?.id !== moveId) return true;
    if (move.isHandedOver) return false;
    this.#forget("movingOut");
    this.#sendAssignment();
    return true;
  }

  // On the old server. False if the move was cancelled.
  handOver(moveId: string): boolean {
    const move = this.#get("movingOut");
    if (move?.id !== moveId) return false;
    this.#put("movingOut", { ...move, isHandedOver: true });
    return true;
  }

  // On the old server. Null if the move was cancelled.
  sourceFor(moveId: string) {
    if (this.#get("movingOut")?.id !== moveId) return null;
    // It has to accept the token that goes with this.
    this.#sendNewTokenKeys();
    const { address, channelKey, isOnline } = this.info();
    return { address: isOnline ? address : "", channelKey };
  }

  // On the old server. What the new one has to take over before it releases this one: it has to refuse older tokens too,
  // in case the household was there before, and to remove the tunnel.
  leftFor(householdId: string): {
    latestPeople: KnownSince | undefined;
    memberChanges: MemberChange[];
    mayHaveTunnel: boolean;
  } {
    if (this.#get("household")?.id !== householdId) {
      return { latestPeople: undefined, memberChanges: [], mayHaveTunnel: false };
    }
    return {
      latestPeople: this.#get("latestPeople"),
      memberChanges: this.#memberChanges(),
      mayHaveTunnel: this.#mayHaveTunnel(),
    };
  }

  // On the new server, which then finishes the move by itself once it's ready. False if it can't take a household.
  async startMovingIn(move: Omit<MoveIn, "progress" | "isHandedOver">): Promise<boolean> {
    if (this.#get("household") || this.#get("movingIn") || !this.#socket()) return false;
    this.#put("movingIn", { ...move, progress: MoveProgress.COPYING, isHandedOver: false });
    this.#sendAssignment();
    if (move.isReady) await this.ctx.storage.setAlarm(Date.now());
    return true;
  }

  // On the new server.
  async stopMovingIn(moveId: string) {
    const move = this.#get("movingIn");
    if (move?.id !== moveId || move.isHandedOver) return;
    this.#forget("movingIn");
    this.#sendAssignment();
    await this.#eraseIfUnused();
  }

  // On the new server. False if the household was deleted meanwhile, which ends the move.
  async #takeOver({ id, household, from }: MoveIn): Promise<boolean> {
    const left = await exports.HomeServer.getByName(from).leftFor(household.id);
    if (this.#get("movingIn")?.id !== id) return false;
    const { latestPeople, memberChanges: earlier, mayHaveTunnel } = left;
    if (latestPeople) this.#put("latestPeople", laterOf(latestPeople, this.#get("latestPeople")));
    if (mayHaveTunnel) this.#put("mayHaveTunnel", true);
    const latest = new Map<string, MemberChange>();
    for (const change of [...earlier, ...this.#memberChanges()]) {
      if (change.changedAt >= (latest.get(change.userId)?.changedAt ?? 0)) {
        latest.set(change.userId, change);
      }
    }
    this.#put("memberChanges", [...latest.values()]);
    return true;
  }

  // Each step can be repeated, because an alarm that fails runs again.
  async #finishMove(settings: TunnelSettings | null) {
    const move = this.#get("movingIn");
    const serverId = this.#get("serverId");
    if (!move?.isReady || !serverId) return;
    const { id, household, from, label } = move;
    const oldServer = exports.HomeServer.getByName(from);
    if (!move.isHandedOver) {
      if (!(await oldServer.handOver(id))) {
        await this.stopMovingIn(id);
        return;
      }
      this.#put("movingIn", { ...move, isHandedOver: true });
    }
    // Once the database names this server, it's the one that's asked whom the household knows.
    if (!(await this.#takeOver(move))) return;
    const db = openDatabase(this.env);
    try {
      await db
        .update(households)
        .set({ serverId, serverLabel: label })
        .where(and(eq(households.id, household.id), eq(households.serverId, from)));
    } finally {
      // This object can live on for long after the connection is needed.
      await db.$client.end();
    }
    // Again, for what changed until then.
    if (!(await this.#takeOver(move))) return;
    await oldServer.release(household.id, { hasMoved: true });
    // The old computer may not hear of this for a while, and would keep getting some of the tunnel's connections.
    if (settings) await removeTunnel(settings, household.id);
    if (this.#get("movingIn")?.id !== id) return;
    this.#put("household", household);
    this.#put("moveId", id);
    this.#forget("movingIn", "reservations", "code");
    this.#sendAssignment();
    await this.#assignTunnelIfNeeded();
  }

  async #sendMoveSource(socket: WebSocket) {
    const move = this.#get("movingIn");
    const serverId = this.#get("serverId");
    if (!move || !serverId) return;
    const { id, household, from } = move;
    const source = await exports.HomeServer.getByName(from).sourceFor(id);
    if (!source) {
      await this.stopMovingIn(id);
      return;
    }
    this.#send(socket, {
      case: "moveSource",
      value: {
        url: source.address,
        channelKey: source.channelKey,
        token: await signMoveToken(this.env, { id, householdId: household.id, from, to: serverId }),
        moveId: id,
      },
    });
  }

  async #moveReported({ moveId, progress }: MoveReport) {
    const move = this.#get("movingIn");
    // While nobody approves the move, the server says so every few seconds.
    if (move?.id !== moveId || move.isReady || move.progress === progress) return;
    const isReady = progress === MoveProgress.READY;
    this.#put("movingIn", { ...move, progress, isReady });
    if (isReady) await this.ctx.storage.setAlarm(Date.now());
  }

  // False if it's offline, can't update itself, or its household is moving.
  requestUpdate(): boolean {
    if (!this.#socket() || !this.#get("canUpdate")) return false;
    if (this.#get("movingOut") || this.#get("movingIn")) return false;
    if (isUpdating(this.#updateState())) return true;
    this.#put("updateRequestedAt", Date.now());
    this.#broadcast({ case: "updateRequest", value: {} });
    return true;
  }

  #updateState(): UpdateState {
    if (Date.now() - (this.#get("updateRequestedAt") ?? 0) < UPDATE_ANSWER_MS) {
      return UpdateState.BACKING_UP;
    }
    const state = this.#get("update")?.state ?? UpdateState.UNSPECIFIED;
    const isOver = Date.now() - this.#lastSeenAt() > UPDATE_RESTART_MS;
    return isUpdating(state) && isOver ? UpdateState.UNSPECIFIED : state;
  }

  // A connection can outlive a deploy that changes the keys, and the server would refuse tokens signed with a new one.
  #sendNewTokenKeys() {
    const current = this.#tokenKeys();
    const isOutdated = this.#provedSockets().some(
      (socket) => (socket.deserializeAttachment() as { tokenKeys?: string }).tokenKeys !== current,
    );
    if (isOutdated) this.#sendAssignment();
  }

  #tokenKeys = () =>
    publicKeys(this.env)
      .map((key) => key.toBase64())
      .join();

  info(): ServerInfo {
    const socket = this.#socket();
    return {
      isOnline: !!socket,
      isPaired: !!this.#get("household") || !!this.#get("movingIn"),
      computerName: this.#get("computerName") ?? "",
      version: this.#get("version") ?? "",
      channelKey: this.#get("channelKey") ?? new Uint8Array(),
      canMove: this.#get("canMove") ?? false,
      protocol: this.#get("protocol") ?? 0,
      canUpdate: this.#get("canUpdate") ?? false,
      latestVersion: this.#get("update")?.latestVersion ?? "",
      updateState: this.#updateState(),
      lastSeenAt: this.#lastSeenAt(),
      address: this.#get("address") ?? "",
      ...this.#people(),
      checksPeople: !!this.#get("people"),
      movingOut: this.#get("movingOut"),
      movingIn: this.#get("movingIn"),
    };
  }

  #socket(): WebSocket | undefined {
    return this.ctx
      .getWebSockets()
      .find((s) => s.readyState === WebSocket.OPEN && Date.now() - this.#lastHeard(s) < ONLINE_MS);
  }

  // 0 if it hasn't proved who it is.
  #lastHeard(socket: WebSocket): number {
    const connection = socket.deserializeAttachment() as Connection;
    if (!("provedAt" in connection)) return 0;
    const ping = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0;
    return Math.max(connection.provedAt, ping);
  }

  // Also of a connection that's gone without having been closed yet.
  #lastSeenAt = () =>
    Math.max(
      this.#get("lastSeenAt") ?? 0,
      ...this.ctx.getWebSockets().map((socket) => this.#lastHeard(socket)),
    );

  #rememberLastSeen(socket: WebSocket) {
    const heard = this.#lastHeard(socket);
    if (heard > (this.#get("lastSeenAt") ?? 0)) this.#put("lastSeenAt", heard);
  }

  #provedSockets = () => this.ctx.getWebSockets().filter((socket) => this.#lastHeard(socket));

  #broadcast(message: ToServer) {
    for (const socket of this.#provedSockets()) this.#send(socket, message);
  }

  #send(socket: WebSocket, message: ToServer) {
    // Sending to one that was closed fails. It stays in getWebSockets until the other side answers or the connection is
    // found to be gone, which can take long after a computer lost its connection.
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(toBinary(ToServerSchema, create(ToServerSchema, { message })));
  }
}

export const isUpdating = (state: UpdateState) =>
  state !== UpdateState.UNSPECIFIED && state !== UpdateState.FAILED;

type ToServer = NonNullable<MessageInitShape<typeof ToServerSchema>["message"]>;

const readMessage = (data: ArrayBuffer) =>
  fromBinary(FromServerSchema, new Uint8Array(data)).message;

export function readServerId(id: string): Uint8Array<ArrayBuffer> | null {
  try {
    const key = Uint8Array.fromBase64(id, { alphabet: "base64url", lastChunkHandling: "loose" });
    // One key can be written in several ways, and each would get its own object.
    const isOnlyWay = key.toBase64({ alphabet: "base64url", omitPadding: true }) === id;
    return key.length === 32 && isOnlyWay ? key : null;
  } catch {
    return null;
  }
}

async function isProof(origin: string, serverId: string, nonce: Uint8Array, proof: Proof) {
  const publicKey = readServerId(serverId);
  if (!publicKey || ![0, 32].includes(proof.channelKey.length)) return false;
  const text = new TextEncoder().encode(`moneymap-home-server\n${origin}\n`);
  const signed = await new Blob([
    text,
    new Uint8Array(nonce),
    new Uint8Array(proof.channelKey),
  ]).arrayBuffer();
  const key = await crypto.subtle.importKey("raw", publicKey, "Ed25519", false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, new Uint8Array(proof.signature), signed);
}

// Browsers only open unencrypted connections from an https page to the same computer, which is useful for trying it out.
function isAddress(address: string): boolean {
  if (address === "") return true;
  const url = URL.parse(address);
  if (!url || address.length > MAX_TEXT || url.origin !== address) return false;
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname))
  );
}
