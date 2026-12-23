import { DurableObject, exports } from "cloudflare:workers";
import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";
import { timestampFromMs } from "@bufbuild/protobuf/wkt";
import { FromServerSchema, type Proof, ToServerSchema } from "@moneymap/contract/cloud";
import { LASTS_SECONDS, publicKeys } from "./accessTokens";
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
const TUNNEL_RETRY_MS = 60_000;
// Home servers accept tokens a minute longer than they last.
const MEMBER_CHANGE_LASTS_MS = (LASTS_SECONDS + 2 * 60) * 1000;
const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_TEXT = 200;

export interface PairedHousehold {
  id: string;
  currency: string;
  timeZone: string;
}

interface MemberChange {
  userId: string;
  changedAt: number;
}

interface Saved {
  serverId: string;
  computerName: string;
  version: string;
  channelKey: Uint8Array;
  address: string;
  lastSeenAt: number;
  // One of these becomes household once the database has it too.
  reservations: PairedHousehold[];
  household: PairedHousehold;
  tunnel: AssignedTunnel;
  code: { code: string; expiresAt: number };
  memberChanges: MemberChange[];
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
  lastSeenAt: number;
  // An https or loopback http URL, or "" if the server has none.
  address: string;
}

// Holds the WebSocket of one home server, and what the cloud knows about that server. It's named by the server's id.
export class HomeServer extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answers without loading the object, which keeps servers that stay connected free.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  #get<K extends keyof Saved>(key: K): Saved[K] | undefined {
    return this.ctx.storage.kv.get<Saved[K]>(key);
  }
  #put<K extends keyof Saved>(key: K, value: Saved[K]) {
    this.ctx.storage.kv.put(key, value);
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
        message.case === "proof" &&
        (await isProof(this.env.APP_ORIGIN, serverId, connection.nonce, message.value))
      ) {
        await this.#proved(socket, serverId, message.value);
      } else socket.close(1008, "prove who you are first");
      return;
    }
    switch (message.case) {
      case "address":
        if (isAddress(message.value.url)) this.#put("address", message.value.url);
        break;
      case "pairingCodeRequest":
        await this.#sendPairingCode(socket);
        break;
    }
  }

  override webSocketClose(socket: WebSocket) {
    this.#rememberLastSeen(socket);
  }
  override webSocketError(socket: WebSocket) {
    this.#rememberLastSeen(socket);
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
    this.#put("lastSeenAt", now);
    // It hasn't said yet where it can be reached since it started.
    this.#put("address", "");
    this.#sendAssignment();
    await this.#assignTunnelIfNeeded();
  }

  #sendAssignment() {
    const household = this.#get("household");
    const tunnel = this.#get("tunnel");
    const settings = tunnelSettings(this.env);
    this.#broadcast({
      case: "assignment",
      value: {
        tokenKeys: publicKeys(this.env),
        ...(household && { household }),
        memberChanges: this.#memberChanges().map(({ userId, changedAt }) => ({
          userId,
          changedAt: timestampFromMs(changedAt),
        })),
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
    if (this.#get("household")) return;
    const serverId = this.#get("serverId");
    if (!serverId) return;
    let current = this.#get("code");
    if (!current || current.expiresAt - Date.now() < CODE_REUSED_MS || !(await isStillOurs())) {
      const expiresAt = Date.now() + CODE_LASTS_MS;
      let code: string;
      do code = newPairingCode();
      while (!(await exports.PairingCode.getByName(code).claim(serverId, expiresAt)));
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

  #needsTunnel(settings: TunnelSettings) {
    const tunnel = this.#get("tunnel");
    return !!this.#get("household") && !(tunnel && isUnder(tunnel.hostname, settings));
  }

  async #assignTunnelIfNeeded() {
    const settings = tunnelSettings(this.env);
    if (settings && this.#needsTunnel(settings)) await this.ctx.storage.setAlarm(Date.now());
  }

  // Creating or removing a tunnel takes a few calls that can fail.
  override async alarm() {
    const settings = tunnelSettings(this.env);
    if (!settings) return;
    // Apart, so that an old tunnel that can't be removed doesn't keep the next household from getting one.
    const results = await Promise.allSettled([
      this.#assignTunnel(settings),
      this.#removeUnusedTunnels(settings),
    ]);
    const errors = results.flatMap((result) => (result.status === "rejected" ? result.reason : []));
    if (!errors.length) return;
    console.error("setting up tunnels", ...errors);
    // Throwing would have it tried again only a few times:
    // https://developers.cloudflare.com/durable-objects/api/alarms/
    await this.ctx.storage.setAlarm(Date.now() + TUNNEL_RETRY_MS);
  }

  async #assignTunnel(settings: TunnelSettings) {
    const household = this.#get("household");
    if (!household || !this.#needsTunnel(settings)) return;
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
    if (this.#get("household") || !this.#socket()) return false;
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
  memberChanged(householdId: string, userId: string) {
    // Also if it's only reserved, because it can be confirmed at any moment.
    const isReserved = this.#get("reservations")?.some(({ id }) => id === householdId);
    if (this.#get("household")?.id !== householdId && !isReserved) return;
    const others = this.#memberChanges().filter((change) => change.userId !== userId);
    this.#put("memberChanges", [...others, { userId, changedAt: Date.now() }]);
    this.#sendAssignment();
  }

  #memberChanges = () =>
    (this.#get("memberChanges") ?? []).filter(
      ({ changedAt }) => Date.now() - changedAt < MEMBER_CHANGE_LASTS_MS,
    );

  // The household was deleted. The server keeps its records, and can be paired again.
  async release(householdId: string) {
    const reservations = this.#get("reservations")?.filter(({ id }) => id !== householdId);
    if (reservations) this.#put("reservations", reservations);
    if (this.#get("household")?.id !== householdId) return;
    // Also without a saved tunnel, because one may be half made.
    this.#put("unusedTunnels", [...(this.#get("unusedTunnels") ?? []), householdId]);
    await this.ctx.storage.setAlarm(Date.now());
    for (const key of ["household", "tunnel", "memberChanges"] satisfies (keyof Saved)[]) {
      this.ctx.storage.kv.delete(key);
    }
    this.#sendAssignment();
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
      isPaired: !!this.#get("household"),
      computerName: this.#get("computerName") ?? "",
      version: this.#get("version") ?? "",
      channelKey: this.#get("channelKey") ?? new Uint8Array(),
      lastSeenAt: socket ? this.#lastHeard(socket) : (this.#get("lastSeenAt") ?? 0),
      address: this.#get("address") ?? "",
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

  #rememberLastSeen(socket: WebSocket) {
    const heard = this.#lastHeard(socket);
    if (heard > (this.#get("lastSeenAt") ?? 0)) this.#put("lastSeenAt", heard);
  }

  #provedSockets = () => this.ctx.getWebSockets().filter((socket) => this.#lastHeard(socket));

  #broadcast(message: ToServer) {
    for (const socket of this.#provedSockets()) this.#send(socket, message);
  }

  #send(socket: WebSocket, message: ToServer) {
    socket.send(toBinary(ToServerSchema, create(ToServerSchema, { message })));
  }
}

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
