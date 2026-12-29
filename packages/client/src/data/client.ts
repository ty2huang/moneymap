import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { createStore } from "zustand/vanilla";
import { type Connection, connect } from "../channel/connection";
import { setHouseholdClock } from "../lib/dates";
import { uuidv7 } from "../lib/uuid";
import { whileUsed } from "../lib/whileUsed";
import { readChangeSet, readRecord, writeEdit } from "./codec";
import { consequencesOf } from "./consequences";
import {
  joinStep,
  type Left,
  type SheetName,
  type Step,
  sheetOf,
  stepOf,
  Touched,
  takeBack,
} from "./history";
import {
  type ChangeSet,
  type Edit,
  KINDS,
  type Kind,
  type MemberSettings,
  noRecords,
  type Page,
  type Records,
  type Role,
} from "./model";
import { Whereabouts } from "./presence";
import { refusalText } from "./refusals";

export const PROTOCOL = 4;
// The oldest one this app can use. People see that their server needs an update if theirs is older, so release a server
// that knows a newer one, and give people a few days to get it, before releasing an app that needs it.
const OLDEST_SERVER_PROTOCOL = 4;
// Servers from before there were numbers say 0.
export const isTooOld = (protocol: number) => Math.max(protocol, 1) < OLDEST_SERVER_PROTOCOL;
const RETRY_MS = [500, 1000, 2000, 4000, 8000];
// A connection can die without either side being told, such as when a laptop sleeps.
const ANSWER_MS = 15_000;
const MOST_STEPS = 100;
const SHORT_OUTAGE_MS = 3000;
const LONG_OUTAGE_MS = 60_000;

export type Refusal =
  | "no-access"
  // The home server or the cloud doesn't know this device, or not any more.
  | "unknown-device"
  | "server-too-old"
  | "server-changed"
  | "app-too-old"
  | "bad-token"
  | "signed-out";

// Thrown by getAccess when trying again wouldn't help.
export class AccessRefused extends Error {
  readonly refusal: Refusal;
  constructor(refusal: Refusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

export interface Access {
  // Of the WebSocket. It can be different each time.
  url: string;
  token: string;
  // The home server's public key, to encrypt to. Null only for one in local mode, which has no encryption.
  serverKey: Uint8Array | null;
  // Shows that this connection is from one of the person's devices. Missing in local mode, which has no sign-in.
  prove?: (binding: Uint8Array) => Promise<pb.DeviceProof>;
}

export type GetAccess = (options: { isRefused: boolean }) => Access | Promise<Access>;

export interface HouseholdState {
  status: "connecting" | "live" | "refused";
  refusal: Refusal | null;
  outage: "none" | "short" | "long";
  // Stays true while reconnecting, so the last records stay on screen.
  loaded: boolean;
  // The database the displayed records came from. A draft is valid only in that database.
  epoch: string;
  role: Role;
  records: Records;
  // Includes changes held for review, so closing a tab still warns about them.
  unsaved: number;
  review: readonly UnsavedCommit[];
  syncing: boolean;
  // The sheets that have something to undo or redo.
  canUndo: readonly SheetName[];
  canRedo: readonly SheetName[];
  // Goes up whenever what the server works out, such as balances, may have changed.
  reportsVersion: number;
}

export const canEditRecords = ({ role, status }: HouseholdState) =>
  status === "live" && role !== "viewer";

// Only compare against the server once the local overlay is gone.
export const recordsForReview = (s: HouseholdState) =>
  s.status === "live" && !s.syncing && s.unsaved === s.review.length ? s.records : null;

export interface RefusedEdit {
  edit: Edit;
  errors: pb.Error[];
  reason?: "offline" | "review";
}
export interface Outcome {
  saved: boolean;
  refused: RefusedEdit[];
}
export interface UndoResult {
  done: boolean;
  left: Left[];
}

// partOf: see save.
type Origin = "edit" | "undo" | "redo" | { partOf: string };
type AnyRecord = { id: string };

interface Pending {
  // Missing on changes held for review and those kept by older versions. Never retry them.
  epoch?: string;
  commitId: string;
  edits: Edit[];
  shown: Edit[];
  deleted?: Record<number, AnyRecord>;
  allOrNothing: boolean;
  origin: Origin;
  // Its change set has been applied, so it no longer goes on top of the confirmed records.
  landed: boolean;
  answer: Outcome | null;
  resolve: (outcome: Outcome) => void;
}

// An edit that the server hasn't answered yet, as plain JSON.
export type UnsavedCommit = Omit<Pending, "landed" | "answer" | "resolve">;

// Includes changes held for review. Only unanswered commits from the same epoch can be retried.
export interface UnsavedEdits {
  // If this throws, so does making the client.
  read: () => UnsavedCommit[];
  // Return false if a previous copy could still retry a held edit, or a requested removal failed.
  // A failed removal must leave the original list intact.
  write: (commits: UnsavedCommit[], removeId?: string) => boolean;
  // For those from before the app started, which nothing else waits for.
  onRefused: (refused: RefusedEdit[]) => void;
}

interface SaveOptions {
  allOrNothing?: boolean;
  partOf?: string;
}

interface Asked {
  resolve: (answer: pb.ServerMessage["message"]) => void;
  reject: (error: Error) => void;
}

// What the app is running on.
export interface Device {
  isInFront: () => boolean;
  // Phones cut off apps that are in the back, so this disconnects before that and connects again in the front.
  sleepsInBack?: boolean;
  // Has to call wake when the app comes to the front or goes to the back, and when the network is back, until the
  // function it returns is called.
  watch: (app: { wake: () => void; hasUnsaved: () => boolean }) => () => void;
}

interface Options {
  device: Device;
  // Called for each connection, and each time the token needs renewing. isRefused means that the server refused the last
  // one, so it has to be a new one.
  getAccess: GetAccess;
  // Called each time getAccess or the home server refuses this device.
  onRefusal?: (refusal: Refusal) => void;
  // Leave this out if tokens don't expire.
  renewEveryMs?: number;
  appVersion: string;
  // The page on screen, to show to other members. Null on one they can't see, such as while signing in.
  page?: { read: () => Page | null; subscribe: (onChange: () => void) => () => void };
  // Leave this out if the app can warn people before it ends.
  unsaved?: UnsavedEdits;
  openSocket?: (url: string) => WebSocket;
}

const REFUSALS: Partial<Record<pb.Refused_Reason, Refusal>> = {
  [pb.Refused_Reason.NO_ACCESS]: "no-access",
  [pb.Refused_Reason.SERVER_TOO_OLD]: "server-too-old",
  [pb.Refused_Reason.APP_TOO_OLD]: "app-too-old",
  [pb.Refused_Reason.BAD_TOKEN]: "bad-token",
  [pb.Refused_Reason.UNKNOWN_DEVICE]: "unknown-device",
};

export class HouseholdClient {
  readonly #store = createStore<HouseholdState>(() => ({
    status: "connecting",
    refusal: null,
    outage: "none",
    loaded: false,
    epoch: "",
    syncing: false,
    role: "viewer",
    records: noRecords(),
    unsaved: 0,
    review: [],
    canUndo: [],
    canRedo: [],
    reportsVersion: 0,
  }));
  readonly store = whileUsed(this.#store, () => {
    this.start();
    return () => this.stop();
  });

  // For caching answers: reportsVersion starts over with each client.
  readonly id = uuidv7();
  readonly presence: Whereabouts;
  readonly #options: Options;
  #connection: Connection | null = null;
  #stopped = true;
  // The latest attempt to connect. The results of earlier ones are ignored.
  #connecting: symbol | undefined;
  #attempt = 0;
  #wasInBack = false;
  #isTokenNew = false;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #outageTimers: ReturnType<typeof setTimeout>[] = [];
  #requestId = 0;
  #serverKey: Uint8Array | null = null;
  #renewing: ReturnType<typeof setInterval> | undefined;
  #renewals = new Set<number>();
  #leavePage: (() => void) | undefined;
  #leaveDevice: (() => void) | undefined;
  #timeouts = new Map<number, ReturnType<typeof setTimeout>>();

  // The server's records up to #seq, without this app's unsaved edits.
  #confirmed = noRecords();
  #seq = 0;
  #epoch = "";
  // Live updates that arrive during a load wait here until the load is complete.
  #loading: { fresh: Records | null; waiting: ChangeSet[] } | null = null;

  #pending: Pending[] = [];
  #checkingEpoch = false;
  #review: UnsavedCommit[] = [];
  #sent = new Map<number, Pending>();
  #asked = new Map<number, Asked>();
  #undo: Step[] = [];
  #redo: Step[] = [];
  #stepping: Promise<unknown> = Promise.resolve();
  #touched = new Touched();

  constructor(options: Options) {
    this.#options = options;
    this.presence = new Whereabouts(options.device.isInFront);
    const { unsaved } = options;
    if (!unsaved) return;
    this.#pending = unsaved.read().map((commit) => ({
      ...commit,
      landed: false,
      answer: null,
      resolve: ({ refused }) => {
        if (refused.length && refused[0]?.reason !== "review") unsaved.onRefused(refused);
      },
    }));
    this.#store.setState({ unsaved: this.#pending.length });
  }

  // Which home server this is connected to, or was last. Renewing the token can name another one before then. Null in
  // local mode.
  get serverKey(): Uint8Array | null {
    return this.#serverKey;
  }

  // Background edits must still belong to the records that prompted them.
  get epoch(): string {
    return this.#epoch;
  }

  start() {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#leaveDevice = this.#options.device.watch({
      wake: this.#wake,
      hasUnsaved: () => this.#store.getState().unsaved > 0,
    });
    this.#leavePage = this.#options.page?.subscribe(this.#followPage);
    this.#followPage();
    this.#beginOutage();
    void this.#connect();
  }

  stop() {
    this.#stopped = true;
    this.#connecting = undefined;
    this.#leaveDevice?.();
    this.#leavePage?.();
    this.#endOutage();
    clearTimeout(this.#retry);
    this.#drop();
    this.#store.setState({ status: "connecting" });
  }

  // Calls back each time the records are up to date after connecting. Unlike a subscription to the store, it doesn't keep
  // the household open.
  onLive(listener: () => void): () => void {
    return this.#store.subscribe((now, before) => {
      if (now.status === "live" && before.status !== "live") listener();
    });
  }

  retry() {
    if (this.#stopped || this.#connection) return;
    clearTimeout(this.#retry);
    this.#attempt = 0;
    this.#store.setState({ status: "connecting", refusal: null });
    this.#beginOutage();
    void this.#connect();
  }

  #beginOutage() {
    if (this.#outageTimers.length) return;
    this.#outageTimers = [
      setTimeout(() => this.#store.setState({ outage: "short" }), SHORT_OUTAGE_MS),
      setTimeout(() => this.#store.setState({ outage: "long" }), LONG_OUTAGE_MS),
    ];
  }

  #endOutage() {
    for (const timer of this.#outageTimers) clearTimeout(timer);
    this.#outageTimers = [];
    this.#store.setState({ outage: "none" });
  }

  #followPage = () => this.presence.goTo(this.#options.page?.read() ?? null);

  #wake = () => {
    this.presence.update();
    const { isInFront, sleepsInBack } = this.#options.device;
    if (!isInFront()) {
      this.#wasInBack = true;
      this.#sleepIfDone();
      return;
    }
    if (sleepsInBack && this.#wasInBack) {
      // The phone may have cut it off without saying so.
      this.#drop();
      this.#endOutage();
    }
    this.#wasInBack = false;
    if (!this.#connection) this.retry();
    else if (this.#store.getState().status === "live" && !this.#loading) this.#load();
  };

  // Unsaved edits keep it connected in the back, for as long as the phone allows.
  #sleepIfDone() {
    const { isInFront, sleepsInBack } = this.#options.device;
    if (!sleepsInBack || isInFront() || this.#pending.length) return;
    if (this.#store.getState().status === "refused") return;
    this.#connecting = undefined;
    clearTimeout(this.#retry);
    this.#endOutage();
    this.#drop();
    this.#store.setState({ status: "connecting" });
  }

  async #connect({ isRefused } = { isRefused: false }) {
    const attempt = Symbol();
    this.#isTokenNew = isRefused;
    this.#connecting = attempt;
    let access: Access;
    try {
      access = await this.#options.getAccess({ isRefused });
    } catch (error) {
      if (attempt !== this.#connecting) return;
      if (error instanceof AccessRefused) this.#refuse(error.refusal);
      else this.#retryLater();
      return;
    }
    if (attempt !== this.#connecting) return;
    const { openSocket } = this.#options;
    this.#serverKey = access.serverKey;
    this.#connection = connect({
      url: access.url,
      serverKey: access.serverKey,
      openSocket,
      onOpen: (binding) => void this.#sayHello(access, binding),
      onMessage: (message) => {
        try {
          this.#receive(fromBinary(pb.ServerMessageSchema, message));
        } catch (error) {
          console.error("Couldn't use a message from the server", error);
          this.#lost();
        }
      },
      onClose: () => this.#lost(),
    });
  }

  async #sayHello({ token, prove }: Access, binding: Uint8Array | null) {
    const connection = this.#connection;
    let device: pb.DeviceProof | undefined;
    try {
      device = binding && prove ? await prove(binding) : undefined;
    } catch (error) {
      console.error("Couldn't show which device this is", error);
      if (connection === this.#connection) this.#lost();
      return;
    }
    if (connection !== this.#connection) return;
    // A full phone may fail to record a hold after a restore. Pause retries on disk before learning the new epoch.
    if (this.#options.unsaved && this.#pending.some((p) => p.epoch)) {
      this.#checkingEpoch = true;
      if (!this.#persist()) {
        this.#lost();
        return;
      }
    }
    this.#request({
      case: "hello",
      value: create(pb.HelloSchema, {
        accessToken: token,
        appVersion: this.#options.appVersion,
        protocol: PROTOCOL,
        ...(device && { device }),
      }),
    });
  }

  #drop() {
    const connection = this.#connection;
    this.#connection = null;
    this.presence.disconnected();
    this.#loading = null;
    this.#sent.clear();
    clearInterval(this.#renewing);
    this.#renewals.clear();
    for (const { reject } of this.#asked.values()) reject(new Error("The connection was lost"));
    this.#asked.clear();
    for (const timeout of this.#timeouts.values()) clearTimeout(timeout);
    this.#timeouts.clear();
    connection?.close();
  }

  #lost() {
    this.#drop();
    this.#store.setState({ status: "connecting" });
    this.#beginOutage();
    this.#retryLater();
  }

  #retryLater() {
    if (this.#stopped) return;
    const wait = RETRY_MS[Math.min(this.#attempt++, RETRY_MS.length - 1)] ?? 0;
    clearTimeout(this.#retry);
    // The randomness keeps every app from coming back at the same moment after the server
    // restarts.
    this.#retry = setTimeout(() => void this.#connect(), wait * (0.75 + Math.random() / 2));
  }

  #tell(message: pb.ClientMessage["message"]): number {
    const requestId = ++this.#requestId;
    const bytes = toBinary(
      pb.ClientMessageSchema,
      create(pb.ClientMessageSchema, { requestId, message }),
    );
    this.#connection?.send(bytes);
    return requestId;
  }

  #request(message: pb.ClientMessage["message"]): number {
    const requestId = this.#tell(message);
    this.#expectAnswer(requestId);
    return requestId;
  }

  #expectAnswer(requestId: number) {
    clearTimeout(this.#timeouts.get(requestId));
    this.#timeouts.set(
      requestId,
      setTimeout(() => this.#lost(), ANSWER_MS),
    );
  }

  #receive({ requestId, message }: pb.ServerMessage) {
    clearTimeout(this.#timeouts.get(requestId));
    this.#timeouts.delete(requestId);
    const asked = this.#asked.get(requestId);
    if (asked) {
      this.#asked.delete(requestId);
      asked.resolve(message);
      return;
    }
    switch (message.case) {
      case "welcome":
        if (isTooOld(message.value.protocol)) {
          this.#refuse("server-too-old");
          break;
        }
        if (this.#renewals.delete(requestId)) {
          if (message.value.epoch !== this.#epoch) this.#lost();
          else this.#welcome(message.value);
          break;
        }
        this.#welcome(message.value);
        this.#load();
        this.#renewLater();
        break;
      case "refused":
        this.#refused(message.value);
        break;
      case "loadPage":
        if (!message.value.done) this.#expectAnswer(requestId);
        this.#loadPage(message.value);
        break;
      case "changeSet":
        this.#changeSet(readChangeSet(message.value));
        break;
      case "commit":
        this.#committed(requestId, message.value);
        break;
      case "reportsChanged":
        this.#reportsChanged();
        break;
      case "presence":
        this.presence.receive(message.value);
        break;
      case "error":
        this.#failed(requestId, message.value);
        break;
    }
  }

  #welcome({ role, epoch, clock, timeZone }: pb.Welcome) {
    if (epoch !== this.#epoch) {
      // A restore can rewind the server's list of commit IDs. Even a retry could then change the restored records.
      this.#epoch = epoch;
      this.#seq = 0;
    }
    const needsReview = (p: Pending) => !p.answer && (!epoch || p.epoch !== epoch);
    const held = this.#pending.filter(needsReview);
    if (held.length || this.#checkingEpoch) {
      this.#checkingEpoch = false;
      this.#review = [...this.#review, ...held.map(keepCommit)];
      this.#setPending(this.#pending.filter((p) => !needsReview(p)));
      for (const pending of held) pending.resolve(refuse(pending.edits, "review"));
    }
    this.#isTokenNew = false;
    setHouseholdClock(clock, timeZone);
    this.#store.setState({
      role: role === pb.Role.OWNER ? "owner" : role === pb.Role.EDITOR ? "editor" : "viewer",
    });
  }

  #renewLater() {
    const { renewEveryMs } = this.#options;
    if (renewEveryMs) this.#renewing = setInterval(() => void this.#renew(), renewEveryMs);
  }

  async #renew() {
    const connection = this.#connection;
    let access: Access;
    try {
      access = await this.#options.getAccess({ isRefused: false });
    } catch (error) {
      // The server hangs up when the old token runs out, and connecting again deals with the error.
      if (error instanceof AccessRefused) this.#options.onRefusal?.(error.refusal);
      return;
    }
    if (!connection || connection !== this.#connection) return;
    const renewToken = create(pb.RenewTokenSchema, { accessToken: access.token });
    this.#renewals.add(this.#request({ case: "renewToken", value: renewToken }));
  }

  #refused({ reason }: pb.Refused) {
    const refusal = REFUSALS[reason];
    if (!refusal) {
      this.#lost();
      return;
    }
    // Tokens stop working before they run out if the person's role changes.
    if (refusal === "bad-token" && !this.#isTokenNew) {
      this.#drop();
      this.#store.setState({ status: "connecting" });
      this.#beginOutage();
      void this.#connect({ isRefused: true });
      return;
    }
    this.#refuse(refusal);
  }

  #refuse(refusal: Refusal) {
    this.#drop();
    this.#endOutage();
    this.#store.setState({ status: "refused", refusal });
    this.#options.onRefusal?.(refusal);
  }

  #failed(requestId: number, error: pb.Error) {
    const pending = this.#sent.get(requestId);
    if (!pending) {
      this.#lost();
      return;
    }
    this.#sent.delete(requestId);
    this.#answer(pending, {
      saved: false,
      refused: pending.edits.map((edit) => ({ edit, errors: [error] })),
    });
  }

  #load() {
    this.#loading = { fresh: null, waiting: [] };
    this.#store.setState({ syncing: true });
    this.#request({
      case: "load",
      value: create(pb.LoadRequestSchema, { sinceSeq: BigInt(this.#seq), epoch: this.#epoch }),
    });
  }

  #loadPage({ replacesAll, records, changeSets, done, seq }: pb.LoadPage) {
    const loading = this.#loading;
    if (!loading) return;
    if (replacesAll) loading.fresh = noRecords();
    if (loading.fresh) {
      for (const message of records) {
        const found = readRecord(message);
        if (found) writable(loading.fresh, found.kind).set(found.id, found.record);
      }
    } else for (const set of changeSets) this.#apply(readChangeSet(set));
    if (!done) return;

    this.#loading = null;
    if (loading.fresh) {
      this.#confirmed = loading.fresh;
      this.#forgetHistory();
      this.#showAll();
    }
    this.#seq = Math.max(this.#seq, Number(seq));
    for (const set of loading.waiting) this.#changeSet(set);
    if (this.#loading) return;
    // A full load has the records but not which commits they came from, so nothing else would settle
    // the commits it covers.
    for (const pending of this.#pending) {
      if (!pending.answer) continue;
      pending.landed = true;
      this.#settle(pending);
    }

    this.#attempt = 0;
    this.#store.setState({
      status: "live",
      refusal: null,
      loaded: true,
      syncing: false,
      epoch: this.#epoch,
    });
    this.#reportsChanged();
    this.#endOutage();
    this.presence.connected((value) => this.#tell({ case: "presence", value }));
    this.#sendPending();
    this.#sleepIfDone();
  }

  #reportsChanged() {
    this.#store.setState((s) => ({ reportsVersion: s.reportsVersion + 1 }));
  }

  // For questions. Changes to records go through save.
  ask(message: pb.ClientMessage["message"]): Promise<pb.ServerMessage["message"]> {
    if (this.#store.getState().status !== "live") {
      return Promise.reject(new Error("There's no connection"));
    }
    return new Promise((resolve, reject) => {
      this.#asked.set(this.#request(message), { resolve, reject });
    });
  }

  #changeSet(set: ChangeSet) {
    if (this.#loading) this.#loading.waiting.push(set);
    else if (set.seq > this.#seq + 1) this.#load();
    else this.#apply(set);
  }

  #apply(set: ChangeSet) {
    if (set.seq <= this.#seq) return;
    const before = this.#confirmed;
    const pending = this.#pending.find((p) => p.commitId === set.commitId);
    const step = pending && stepOf(set, before);
    this.#touched.note(set, before);

    const next: Records = { ...before };
    const changed = new Set<Kind>();
    for (const { kind, id, op, record } of set.changes) {
      if (!changed.has(kind)) {
        changed.add(kind);
        Object.assign(next, { [kind]: new Map(before[kind] as ReadonlyMap<string, AnyRecord>) });
      }
      if (op === "delete") writable(next, kind).delete(id);
      else writable(next, kind).set(id, record);
    }
    this.#confirmed = next;
    this.#seq = set.seq;

    const isGone = set.changes.some(
      ({ op, kind }) => op === "delete" && (kind === "account" || kind === "category"),
    );
    if (isGone) this.#forgetHistory();
    else if (pending && step?.length) this.#remember(step, pending.origin);

    if (pending) pending.landed = true;
    this.#show([
      ...set.changes.map(({ kind, id }): [Kind, string] => [kind, id]),
      ...(pending?.shown ?? []).map(({ kind, id }): [Kind, string] => [kind, id]),
    ]);
    if (pending) this.#settle(pending);
  }

  #visible(kind: Kind, id: string): AnyRecord | undefined {
    let record = this.#confirmed[kind].get(id) as AnyRecord | undefined;
    for (const { shown, landed } of this.#pending) {
      if (landed) continue;
      for (const edit of shown) {
        if (edit.kind !== kind || edit.id !== id) continue;
        if (edit.op === "create") record = edit.record;
        else if (edit.op === "delete") record = undefined;
        else if (record) record = { ...record, ...edit.patch };
        // Members have no settings until they first change one.
        else if (kind === "memberSettings") {
          const none: MemberSettings = {
            id,
            categorySort: null,
            reportHiddenIds: [],
            setupStepsDone: [],
          };
          record = { ...none, ...edit.patch };
        }
      }
    }
    return record;
  }

  #show(touched: [Kind, string][]) {
    const records: Records = { ...this.#store.getState().records };
    const changed = new Set<Kind>();
    for (const [kind, id] of touched) {
      const record = this.#visible(kind, id);
      if (record === records[kind].get(id)) continue;
      if (!changed.has(kind)) {
        changed.add(kind);
        Object.assign(records, {
          [kind]: new Map(records[kind] as ReadonlyMap<string, AnyRecord>),
        });
      }
      if (record) writable(records, kind).set(id, record);
      else writable(records, kind).delete(id);
    }
    this.#publish(changed.size ? records : undefined);
  }

  #showAll() {
    const records = Object.fromEntries(
      KINDS.map((kind) => [kind, new Map(this.#confirmed[kind] as ReadonlyMap<string, AnyRecord>)]),
    ) as unknown as Records;
    this.#store.setState({ records });
    this.#show(this.#pending.flatMap(({ shown }) => shown.map(({ kind, id }) => [kind, id])));
  }

  #publish(records?: Records) {
    this.#store.setState({
      ...(records && { records }),
      unsaved: this.#pending.length + this.#review.length,
      review: this.#review,
      canUndo: sheetsOf([...this.#undo.flat(), ...this.#pending.flatMap(undoableLater)]),
      canRedo: sheetsOf(this.#redo.flat()),
    });
  }

  // Edits that the app makes by itself name the field whose change led to them in partOf. Undoing that change takes them
  // back too, and they never are a step of their own.
  save(edits: Edit[], { allOrNothing = false, partOf }: SaveOptions = {}): Promise<Outcome> {
    return this.#commit(edits, partOf ? { partOf } : "edit", allOrNothing);
  }

  #commit(edits: Edit[], origin: Origin, allOrNothing = false): Promise<Outcome> {
    if (!edits.length) return Promise.resolve({ saved: false, refused: [] });
    if (this.#store.getState().status !== "live" || !this.#connection)
      return Promise.resolve(refuse(edits, "offline"));
    return new Promise((resolve) => {
      const records = this.#store.getState().records;
      // Display only. Sending these as expected values would change which deletes the server accepts.
      const deleted: Record<number, AnyRecord> = {};
      edits.forEach(({ op, kind, id }, index) => {
        const record = op === "delete" && records[kind].get(id);
        if (record) deleted[index] = record;
      });
      const pending: Pending = {
        epoch: this.#epoch,
        commitId: uuidv7(),
        edits,
        shown: [...edits, ...consequencesOf(edits, records)],
        ...(Object.keys(deleted).length && { deleted }),
        allOrNothing,
        origin,
        landed: false,
        answer: null,
        resolve,
      };
      this.#setPending([...this.#pending, pending]);
      this.#show(pending.shown.map(({ kind, id }) => [kind, id]));
      if (this.#store.getState().status === "live") this.#send(pending);
    });
  }

  #setPending(pending: Pending[]) {
    this.#pending = pending;
    this.#persist();
  }

  #persist(review = this.#review, removeId?: string) {
    const unsaved = this.#options.unsaved;
    if (!unsaved) return true;
    // Once held, an edit stays held even if the original database comes back.
    return unsaved.write(
      [
        ...review.map(withoutEpoch),
        ...this.#pending
          .map(keepCommit)
          .map((commit) => (this.#checkingEpoch ? withoutEpoch(commit) : commit)),
      ],
      removeId,
    );
  }

  // Removes only the local copy. Nothing in the household changes.
  discardReviewed(commitId: string) {
    if (!recordsForReview(this.#store.getState())) return false;
    return this.#removeReviewed(commitId);
  }

  // Only for a tab with no persistent copy, after the user confirms losing it without a comparison.
  abandonReviewed(commitId: string) {
    if (this.#options.unsaved || this.#store.getState().status === "live") return false;
    return this.#removeReviewed(commitId);
  }

  #removeReviewed(commitId: string) {
    const remaining = this.#review.filter((commit) => commit.commitId !== commitId);
    if (remaining.length === this.#review.length || !this.#persist(remaining, commitId))
      return false;
    this.#review = remaining;
    this.#publish();
    return true;
  }

  #send(pending: Pending) {
    const { commitId, edits, allOrNothing } = pending;
    const requestId = this.#request({
      case: "commit",
      value: create(pb.CommitRequestSchema, {
        commitId,
        allOrNothing,
        changes: edits.map(writeEdit),
      }),
    });
    this.#sent.set(requestId, pending);
  }

  #sendPending() {
    for (const pending of this.#pending) if (!pending.answer) this.#send(pending);
  }

  #committed(requestId: number, { results, changeSet }: pb.CommitResponse) {
    const pending = this.#sent.get(requestId);
    if (!pending) return;
    this.#sent.delete(requestId);
    const refused = pending.edits.flatMap((edit, i) => {
      const result = results[i];
      return result?.saved ? [] : [{ edit, errors: result?.errors ?? [] }];
    });
    this.#answer(pending, { saved: Boolean(changeSet), refused }, changeSet);
  }

  #answer(pending: Pending, outcome: Outcome, changeSet?: pb.ChangeSet) {
    pending.answer = outcome;
    if (changeSet && Number(changeSet.seq) > this.#seq) this.#changeSet(readChangeSet(changeSet));
    else pending.landed = true;
    this.#settle(pending);
  }

  #settle(pending: Pending) {
    if (!pending.answer || !pending.landed || !this.#pending.includes(pending)) return;
    this.#setPending(this.#pending.filter((p) => p !== pending));
    this.#show(pending.shown.map(({ kind, id }) => [kind, id]));
    pending.resolve(pending.answer);
    this.#sleepIfDone();
  }

  #remember(step: Step, origin: Origin) {
    if (typeof origin === "object") {
      this.#undo = joinStep(this.#undo, step, origin.partOf);
      this.#redo = joinStep(this.#redo, step, origin.partOf);
    } else if (origin === "undo") this.#redo.push(step);
    else {
      this.#undo = [...this.#undo, step].slice(-MOST_STEPS);
      const sheets = sheetsOf(step);
      if (origin === "edit") this.#redo = this.#redo.filter((s) => !isOn(s, sheets));
    }
  }

  #forgetHistory() {
    this.#undo = [];
    this.#redo = [];
  }

  // Takes back the last step on this sheet.
  undo(sheet: SheetName): Promise<UndoResult | null> {
    return this.#stepBack("undo", sheet);
  }
  redo(sheet: SheetName): Promise<UndoResult | null> {
    return this.#stepBack("redo", sheet);
  }

  // Waits for earlier edits to be saved, because a step can only be taken back once the server has
  // confirmed it.
  #stepBack(origin: "undo" | "redo", sheet: SheetName): Promise<UndoResult | null> {
    const connection = this.#connection;
    const canStep = () => connection === this.#connection && canEditRecords(this.#store.getState());
    if (!canStep()) return Promise.resolve(null);
    const run = async (): Promise<UndoResult | null> => {
      while (canStep() && this.#pending.length) await this.#whenSettled();
      if (!canStep()) return null;
      const steps = origin === "undo" ? this.#undo : this.#redo;
      const at = steps.findLastIndex((step) => isOn(step, [sheet]));
      const [step] = at < 0 ? [] : steps.splice(at, 1);
      this.#publish();
      if (!step) return null;
      const { edits, left } = takeBack(step, this.#confirmed, this.#touched);
      const { saved, refused } = await this.#commit(edits, origin);
      return { done: saved, left: [...left, ...refused.flatMap((r) => this.#leftBy(r))] };
    };
    const next = this.#stepping.then(run);
    this.#stepping = next.catch(() => undefined);
    return next;
  }

  #whenSettled(): Promise<void> {
    return new Promise((resolve) => {
      const count = this.#pending.length;
      const stop = this.#store.subscribe(() => {
        if (this.#pending.length >= count) return;
        stop();
        resolve();
      });
    });
  }

  #leftBy({ edit, errors }: RefusedEdit): Left[] {
    const isRow = edit.op !== "update";
    const what = edit.kind === "reimbursement" ? "link" : isRow ? "row" : "cell";
    const since = errors.filter(({ code }) => code === pb.Error_Code.CHANGED_SINCE);
    const gone = errors.some(({ code }) => code === pb.Error_Code.NOT_FOUND) && !this.#has(edit);
    if (gone) return [{ what, gone, by: this.#touched.record(edit.id) }];
    const count = edit.op === "update" ? Object.keys(edit.patch).length : 1;
    const by =
      edit.op === "update"
        ? Object.keys(edit.patch)
            .map((field) => this.#touched.field(edit.id, field))
            .find(Boolean)
        : this.#touched.record(edit.id);
    const left: Left = since.length ? { what, by } : { what, reason: refusalText(errors[0]) };
    return Array.from({ length: what === "cell" ? count : 1 }, () => left);
  }
  #has = ({ kind, id }: Edit) => this.#confirmed[kind].has(id);
}

const keepCommit = ({ landed: _, answer: _a, resolve: _r, ...commit }: Pending): UnsavedCommit =>
  commit;
const withoutEpoch = ({ epoch: _, ...commit }: UnsavedCommit): UnsavedCommit => commit;
const refuse = (edits: Edit[], reason: "offline" | "review"): Outcome => ({
  saved: false,
  refused: edits.map((edit) => ({ edit, errors: [], reason })),
});

const undoableLater = ({ origin, edits }: Pending) => (origin === "edit" ? edits : []);
const sheetsOf = (changes: readonly { kind: Kind }[]) => [
  ...new Set(changes.flatMap(({ kind }) => sheetOf(kind) ?? [])),
];
const isOn = (step: Step, sheets: readonly SheetName[]) =>
  sheetsOf(step).some((sheet) => sheets.includes(sheet));

// Changes a map in place, so it is only safe for maps that nothing else has seen yet.
const writable = (records: Records, kind: Kind) =>
  records[kind] as unknown as Map<string, AnyRecord>;
