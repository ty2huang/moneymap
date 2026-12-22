/*
 * The conversation with the household's server, and the records it keeps.
 *
 * What people see is the server's records with their own unsaved edits on top, so a cell changes as soon as it's edited. Once
 * the server answers, its version takes over. Edits made while the connection is down are sent when it's back, and each has its
 * own id, so sending one twice doesn't save it twice.
 */
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { createStore } from "zustand/vanilla";
import { setTimeZone } from "../lib/dates";
import { uuidv7 } from "../lib/uuid";
import { readChangeSet, readRecord, writeEdit } from "./codec";
import { type Left, type Step, stepOf, Touched, takeBack } from "./history";
import {
  type ChangeSet,
  type Edit,
  KINDS,
  type Kind,
  noRecords,
  type Records,
  type Role,
} from "./model";
import { refusalText } from "./refusals";

const PROTOCOL = 1;
const RETRY_MS = [500, 1000, 2000, 4000, 8000];
/* A connection can die without either side being told, such as when a laptop sleeps. */
const ANSWER_MS = 15_000;
const MOST_STEPS = 100;

export type Refusal = "no-access" | "server-too-old" | "app-too-old" | "bad-token";

export interface HouseholdState {
  /** connecting: not yet, or not any more. It keeps trying, unless it was refused. */
  status: "connecting" | "live" | "refused";
  refusal: Refusal | null;
  /** When the connection was lost, or first tried. Null while it's live. */
  downSince: number | null;
  /** Whether the records have ever arrived. They stay on screen while reconnecting. */
  loaded: boolean;
  role: Role;
  records: Records;
  /** How many edits the server hasn't confirmed. */
  unsaved: number;
  canUndo: boolean;
  canRedo: boolean;
}

export interface RefusedEdit {
  edit: Edit;
  errors: pb.Error[];
}
/** refused: the edits that weren't saved, and why. The rest were. */
export interface Outcome {
  saved: boolean;
  refused: RefusedEdit[];
}
/** done: whether anything changed. */
export interface UndoResult {
  done: boolean;
  left: Left[];
}

type Origin = "edit" | "undo" | "redo";
type AnyRecord = { id: string };

interface Pending {
  commitId: string;
  edits: Edit[];
  /** What it does on screen: the edits, and what follows from them. */
  shown: Edit[];
  allOrNothing: boolean;
  origin: Origin;
  /** Its change set has been applied, so it no longer goes on top. */
  landed: boolean;
  answer: Outcome | null;
  resolve: (outcome: Outcome) => void;
}

interface Options {
  url: string;
  /** A new one each time, as they expire. */
  getToken: () => string | Promise<string>;
  appVersion: string;
  openSocket?: (url: string) => WebSocket;
}

const REFUSALS: Partial<Record<pb.Refused_Reason, Refusal>> = {
  [pb.Refused_Reason.NO_ACCESS]: "no-access",
  [pb.Refused_Reason.SERVER_TOO_OLD]: "server-too-old",
  [pb.Refused_Reason.APP_TOO_OLD]: "app-too-old",
  [pb.Refused_Reason.BAD_TOKEN]: "bad-token",
};

export class HouseholdClient {
  readonly store = createStore<HouseholdState>(() => ({
    status: "connecting",
    refusal: null,
    downSince: Date.now(),
    loaded: false,
    role: "viewer",
    records: noRecords(),
    unsaved: 0,
    canUndo: false,
    canRedo: false,
  }));

  readonly #options: Options;
  #socket: WebSocket | null = null;
  #stopped = true;
  #attempt = 0;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #requestId = 0;
  #timeouts = new Map<number, ReturnType<typeof setTimeout>>();

  /* The server's records, up to #seq. */
  #confirmed = noRecords();
  #seq = 0;
  #epoch = "";
  /* While a load is on its way: the records so far, and any live updates that came meanwhile. */
  #loading: { fresh: Records | null; waiting: ChangeSet[] } | null = null;

  #pending: Pending[] = [];
  #sent = new Map<number, Pending>();
  #undo: Step[] = [];
  #redo: Step[] = [];
  #stepping: Promise<unknown> = Promise.resolve();
  #touched = new Touched();

  constructor(options: Options) {
    this.#options = options;
  }

  /* ---------- Connecting ---------- */

  start() {
    if (!this.#stopped) return;
    this.#stopped = false;
    window.addEventListener("online", this.#wake);
    document.addEventListener("visibilitychange", this.#wake);
    void this.#connect();
  }

  stop() {
    this.#stopped = true;
    window.removeEventListener("online", this.#wake);
    document.removeEventListener("visibilitychange", this.#wake);
    clearTimeout(this.#retry);
    this.#drop();
  }

  /** Tries again now, rather than at the next retry. */
  retry() {
    if (this.#stopped || this.#socket) return;
    clearTimeout(this.#retry);
    this.#attempt = 0;
    this.store.setState({ status: "connecting", refusal: null });
    void this.#connect();
  }

  #wake = () => {
    if (document.visibilityState === "hidden") return;
    if (!this.#socket) this.retry();
    else if (this.store.getState().status === "live" && !this.#loading) this.#load();
  };

  async #connect() {
    let token: string;
    try {
      token = await this.#options.getToken();
    } catch {
      this.#retryLater();
      return;
    }
    if (this.#stopped || this.#socket) return;
    const open = this.#options.openSocket ?? ((url: string) => new WebSocket(url));
    const socket = open(this.#options.url);
    socket.binaryType = "arraybuffer";
    this.#socket = socket;
    socket.onopen = () => {
      const { appVersion } = this.#options;
      this.#request({
        case: "hello",
        value: create(pb.HelloSchema, { accessToken: token, appVersion, protocol: PROTOCOL }),
      });
    };
    socket.onmessage = ({ data }) => {
      if (socket !== this.#socket) return;
      try {
        this.#receive(fromBinary(pb.ServerMessageSchema, new Uint8Array(data as ArrayBuffer)));
      } catch (error) {
        console.error("Couldn't use a message from the server", error);
        this.#lost();
      }
    };
    socket.onclose = () => {
      if (socket === this.#socket) this.#lost();
    };
  }

  /** Lets go of the connection, if there is one. */
  #drop() {
    const socket = this.#socket;
    this.#socket = null;
    this.#loading = null;
    this.#sent.clear();
    for (const timeout of this.#timeouts.values()) clearTimeout(timeout);
    this.#timeouts.clear();
    socket?.close();
  }

  #lost() {
    this.#drop();
    const { downSince } = this.store.getState();
    this.store.setState({ status: "connecting", downSince: downSince ?? Date.now() });
    this.#retryLater();
  }

  #retryLater() {
    if (this.#stopped) return;
    const wait = RETRY_MS[Math.min(this.#attempt++, RETRY_MS.length - 1)] ?? 0;
    clearTimeout(this.#retry);
    /* A bit of chance, so every app doesn't come back at the same moment after the server restarts. */
    this.#retry = setTimeout(() => void this.#connect(), wait * (0.75 + Math.random() / 2));
  }

  /* ---------- Messages ---------- */

  #request(message: pb.ClientMessage["message"]): number {
    const requestId = ++this.#requestId;
    const bytes = toBinary(
      pb.ClientMessageSchema,
      create(pb.ClientMessageSchema, { requestId, message }),
    );
    this.#socket?.send(bytes);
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
    switch (message.case) {
      case "welcome":
        this.#welcome(message.value);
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
      case "error":
        this.#failed(requestId, message.value);
        break;
    }
  }

  #welcome({ role, epoch }: pb.Welcome) {
    if (epoch !== this.#epoch) {
      /* Another database, or one restored from a backup. */
      this.#epoch = epoch;
      this.#seq = 0;
    }
    this.store.setState({
      role: role === pb.Role.OWNER ? "owner" : role === pb.Role.EDITOR ? "editor" : "viewer",
    });
    this.#load();
  }

  #refused({ reason }: pb.Refused) {
    const refusal = REFUSALS[reason];
    if (!refusal) {
      this.#lost(); /* busy: try again shortly */
      return;
    }
    this.#drop();
    this.store.setState({ status: "refused", refusal });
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

  /* ---------- Loading ---------- */

  #load() {
    this.#loading = { fresh: null, waiting: [] };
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
      this.#forgetHistory(); /* there's no telling what changed */
      this.#showAll();
    }
    this.#seq = Math.max(this.#seq, Number(seq));
    for (const set of loading.waiting) this.#changeSet(set);
    if (this.#loading) return; /* one of them was still missing something */

    this.#attempt = 0;
    this.store.setState({ status: "live", refusal: null, downSince: null, loaded: true });
    this.#sendPending();
  }

  /* ---------- Live updates ---------- */

  #changeSet(set: ChangeSet) {
    if (this.#loading) this.#loading.waiting.push(set);
    else if (set.seq > this.#seq + 1) this.#load(); /* one was missed */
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

    /* Undo could bring back something that uses what's gone. */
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

  /* ---------- What's on screen ---------- */

  /** A record as people see it: the server's, with unsaved edits on top. */
  #visible(kind: Kind, id: string): AnyRecord | undefined {
    let record = this.#confirmed[kind].get(id) as AnyRecord | undefined;
    for (const { shown, landed } of this.#pending) {
      if (landed) continue;
      for (const edit of shown) {
        if (edit.kind !== kind || edit.id !== id) continue;
        if (edit.op === "create") record = edit.record;
        else if (edit.op === "delete") record = undefined;
        else if (record) record = { ...record, ...edit.patch };
      }
    }
    return record;
  }

  #show(touched: [Kind, string][]) {
    const records: Records = { ...this.store.getState().records };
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
    this.store.setState({ records });
    this.#show(this.#pending.flatMap(({ shown }) => shown.map(({ kind, id }) => [kind, id])));
  }

  #publish(records?: Records) {
    const { householdSettings } = records ?? this.store.getState().records;
    const [settings] = householdSettings.values();
    if (settings) setTimeZone(settings.timeZone);
    this.store.setState({
      ...(records && { records }),
      unsaved: this.#pending.length,
      canUndo: this.#undo.length > 0 || this.#pending.some((p) => p.origin === "edit"),
      canRedo: this.#redo.length > 0,
    });
  }

  /* ---------- Saving ---------- */

  /**
   * Saves edits to any number of records as one step for undo. They show at once. allOrNothing: saves none unless all can be.
   */
  save(edits: Edit[], { allOrNothing = false } = {}): Promise<Outcome> {
    return this.#commit(edits, "edit", allOrNothing);
  }

  #commit(edits: Edit[], origin: Origin, allOrNothing = false): Promise<Outcome> {
    if (!edits.length) return Promise.resolve({ saved: false, refused: [] });
    return new Promise((resolve) => {
      const pending: Pending = {
        commitId: uuidv7(),
        edits,
        shown: this.#withConsequences(edits),
        allOrNothing,
        origin,
        landed: false,
        answer: null,
        resolve,
      };
      this.#pending.push(pending);
      this.#show(pending.shown.map(({ kind, id }) => [kind, id]));
      if (this.store.getState().status === "live") this.#send(pending);
    });
  }

  /** Deleting a transaction deletes its links too. The server does that itself. */
  #withConsequences(edits: Edit[]): Edit[] {
    const gone = new Set(
      edits.filter((e) => e.op === "delete" && e.kind === "transaction").map((e) => e.id),
    );
    if (!gone.size) return edits;
    const links = [...this.store.getState().records.reimbursement.values()].filter(
      (l) => gone.has(l.expenseId) || gone.has(l.depositId),
    );
    return [
      ...edits,
      ...links.map(({ id }): Edit => ({ op: "delete", kind: "reimbursement", id })),
    ];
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

  /** Once it's answered and its changes are in. */
  #settle(pending: Pending) {
    if (!pending.answer || !pending.landed || !this.#pending.includes(pending)) return;
    this.#pending = this.#pending.filter((p) => p !== pending);
    this.#show(pending.shown.map(({ kind, id }) => [kind, id]));
    pending.resolve(pending.answer);
  }

  /* ---------- Undo and redo ---------- */

  #remember(step: Step, origin: Origin) {
    if (origin === "undo") this.#redo.push(step);
    else {
      this.#undo = [...this.#undo, step].slice(-MOST_STEPS);
      if (origin === "edit") this.#redo = [];
    }
  }

  #forgetHistory() {
    this.#undo = [];
    this.#redo = [];
  }

  undo(): Promise<UndoResult | null> {
    return this.#stepBack("undo");
  }
  redo(): Promise<UndoResult | null> {
    return this.#stepBack("redo");
  }

  /** Null if there's nothing to take back. One at a time, and only once everything before it is saved. */
  #stepBack(origin: "undo" | "redo"): Promise<UndoResult | null> {
    const run = async (): Promise<UndoResult | null> => {
      while (this.#pending.length) await this.#whenSettled();
      const step = (origin === "undo" ? this.#undo : this.#redo).pop();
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
      const stop = this.store.subscribe(({ unsaved }) => {
        if (unsaved >= count) return;
        stop();
        resolve();
      });
    });
  }

  /** The server had the last word: someone's change got there first, or a rule is in the way. */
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

/* Only for maps made here, before anyone else has them. */
const writable = (records: Records, kind: Kind) =>
  records[kind] as unknown as Map<string, AnyRecord>;
