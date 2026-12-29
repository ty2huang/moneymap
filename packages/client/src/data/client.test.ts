import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { householdClock, todayISO } from "../lib/dates";
import { AccessRefused, HouseholdClient, PROTOCOL, type UnsavedCommit } from "./client";
import { type Account, noRecords, type Page, type Transaction } from "./model";
import { fetchBalances } from "./reports";
import { describeCommit, reviewDetails } from "./review";
import { TestDevice } from "./testDevice";

class FakeServer {
  rows = new Map<string, pb.Record>();
  log: pb.ChangeSet[] = [];
  answers = new Map<string, pb.CommitResponse>();
  sockets = new Set<FakeSocket>();
  isUp = true;
  epoch = "one";
  isLosingAnswers = false;
  isLosingLoads = false;
  protocol = PROTOCOL;
  clock: { utcOffsetSeconds: number }[] = [];
  timeZone = "UTC";
  readonly refusedTokens = new Set<string>();
  isForgetful = false;
  renewed: string[] = [];
  balances = new Map<string, bigint>();
  places: pb.Presence[] = [];

  broadcast(set: pb.ChangeSet, except?: FakeSocket) {
    for (const socket of this.sockets) {
      if (socket !== except) socket.receive(0, { case: "changeSet", value: set });
    }
  }

  commit(userId: string, { commitId, changes }: pb.CommitRequest, from: FakeSocket) {
    const known = this.answers.get(commitId);
    if (known) return known;
    const saved: pb.RecordChange[] = [];
    const results = changes.map(({ operation, record, fields, expected }) => {
      const refuse = (code: pb.Error_Code) =>
        create(pb.ChangeResultSchema, { errors: [create(pb.ErrorSchema, { code })] });
      if (!record) return refuse(pb.Error_Code.INVALID);
      const now = this.rows.get(record.id);
      if (operation !== pb.Operation.CREATE && !now) return refuse(pb.Error_Code.NOT_FOUND);
      const has = now?.kind.case === "transaction" ? now.kind.value : undefined;
      const given = record.kind.case === "transaction" ? record.kind.value : undefined;
      const hoped = expected?.kind.case === "transaction" ? expected.kind.value : undefined;
      let next = record;
      if (operation === pb.Operation.UPDATE && has && given) {
        const patch: Partial<pb.Transaction> = {};
        for (const path of fields?.paths ?? []) {
          const field = path === "amount_cents" ? "amountCents" : "payee";
          if (hoped && hoped[field] !== has[field]) return refuse(pb.Error_Code.CHANGED_SINCE);
          Object.assign(patch, { [field]: given[field] });
        }
        const value = create(pb.TransactionSchema, { ...has, ...patch });
        next = create(pb.RecordSchema, { id: record.id, kind: { case: "transaction", value } });
      }
      if (operation === pb.Operation.DELETE) this.rows.delete(record.id);
      else this.rows.set(record.id, next);
      const after = operation === pb.Operation.DELETE ? now : next;
      saved.push(create(pb.RecordChangeSchema, { operation, ...(after && { record: after }) }));
      return create(pb.ChangeResultSchema, { saved: true });
    });
    const response = create(pb.CommitResponseSchema, { results });
    if (saved.length) {
      const seq = BigInt(this.log.length + 1);
      const set = create(pb.ChangeSetSchema, { seq, commitId, userId, changes: saved });
      this.log.push(set);
      response.changeSet = set;
      this.broadcast(set, from);
      const value = create(pb.ReportsChangedSchema);
      for (const socket of this.sockets) socket.receive(0, { case: "reportsChanged", value });
    }
    this.answers.set(commitId, response);
    return response;
  }
}

class FakeSocket {
  binaryType = "";
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  onclose: (() => void) | null = null;
  #userId = "";

  constructor(readonly server: FakeServer) {
    queueMicrotask(() => {
      if (!server.isUp) return this.onclose?.();
      server.sockets.add(this);
      this.onopen?.();
    });
  }
  receive(requestId: number, message: pb.ServerMessage["message"]) {
    const sent = create(pb.ServerMessageSchema, { requestId, message });
    const bytes = toBinary(pb.ServerMessageSchema, sent);
    this.onmessage?.({ data: new Uint8Array(bytes).buffer });
  }
  send(bytes: Uint8Array) {
    const { requestId, message } = fromBinary(pb.ClientMessageSchema, bytes);
    queueMicrotask(() => {
      if (!this.server.sockets.has(this)) return;
      if (message.case === "hello") {
        this.#userId = message.value.accessToken;
        if (this.server.refusedTokens.has(this.#userId)) {
          const value = create(pb.RefusedSchema, {
            reason: pb.Refused_Reason.BAD_TOKEN,
          });
          this.receive(requestId, { case: "refused", value });
          return;
        }
        const { protocol, clock, timeZone } = this.server;
        const role = pb.Role.EDITOR;
        const value = create(pb.WelcomeSchema, {
          role,
          epoch: this.server.epoch,
          protocol,
          clock,
          timeZone,
        });
        this.receive(requestId, { case: "welcome", value });
      } else if (message.case === "renewToken") {
        this.server.renewed.push(message.value.accessToken);
        const { protocol, clock, timeZone } = this.server;
        const role = pb.Role.VIEWER;
        const value = create(pb.WelcomeSchema, {
          role,
          epoch: this.server.epoch,
          protocol,
          clock,
          timeZone,
        });
        this.receive(requestId, { case: "welcome", value });
      } else if (message.case === "load") {
        if (this.server.isLosingLoads) return;
        const { log, rows } = this.server;
        const since = Number(message.value.sinceSeq);
        const isFull = !since || this.server.isForgetful;
        const value = create(pb.LoadPageSchema, {
          replacesAll: isFull,
          records: isFull ? [...rows.values()] : [],
          changeSets: isFull ? [] : log.slice(since),
          done: true,
          seq: BigInt(log.length),
        });
        this.receive(requestId, { case: "loadPage", value });
      } else if (message.case === "commit") {
        const value = this.server.commit(this.#userId, message.value, this);
        if (!this.server.isLosingAnswers) this.receive(requestId, { case: "commit", value });
      } else if (message.case === "presence") {
        this.server.places.push(message.value);
      } else if (message.case === "getBalances" && !this.server.isLosingAnswers) {
        const accounts = [...this.server.balances].map(([accountId, balanceCents]) =>
          create(pb.AccountBalanceSchema, { accountId, balanceCents }),
        );
        const value = create(pb.GetBalancesResponseSchema, { accounts });
        this.receive(requestId, { case: "balances", value });
      }
    });
  }
  close() {
    this.server.sockets.delete(this);
  }
  drop() {
    this.close();
    this.onclose?.();
  }
}

let server: FakeServer;
const clients: HouseholdClient[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  server = new FakeServer();
});
afterEach(() => {
  for (const client of clients.splice(0)) client.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = () => vi.advanceTimersByTimeAsync(20);

type Options = ConstructorParameters<typeof HouseholdClient>[0];

async function join(userId: string, options: Partial<Options> = {}) {
  const client = new HouseholdClient({
    device: new TestDevice(),
    getAccess: () => ({ url: "ws://test/ws", token: userId, serverKey: null }),
    appVersion: "test",
    openSocket: () => new FakeSocket(server) as unknown as WebSocket,
    ...options,
  });
  clients.push(client);
  client.start();
  await settle();
  return client;
}

const ID = "019a0000-0000-7000-8000-000000000001";
const coffee: Transaction = {
  id: ID,
  date: "2026-12-01",
  type: "expense",
  accountId: "a",
  amount: 500,
  payee: "Coffee",
  categoryId: null,
  description: "",
  reimbursable: 0,
};
const add = (client: HouseholdClient) =>
  client.save([{ op: "create", kind: "transaction", id: ID, record: coffee }]);
const change = (client: HouseholdClient, patch: Partial<Transaction>) =>
  client.save([{ op: "update", kind: "transaction", id: ID, patch }]);
const rowOf = (client: HouseholdClient) => client.store.getState().records.transaction.get(ID);

test("an edit shows at once, and then for everyone", async () => {
  const [jordan, sam] = [await join("jordan"), await join("sam")];
  const saving = add(jordan);
  expect(rowOf(jordan)).toEqual(coffee);
  expect(jordan.store.getState().unsaved).toBe(1);
  expect(rowOf(sam)).toBeUndefined();
  await settle();
  expect(await saving).toEqual({ saved: true, refused: [] });
  expect(rowOf(sam)).toEqual(coffee);
  expect(jordan.store.getState().unsaved).toBe(0);
});

test("undo takes back only your own edits", async () => {
  const [jordan, sam] = [await join("jordan"), await join("sam")];
  void add(jordan);
  await settle();
  void change(jordan, { payee: "Coffee bar", amount: 700 });
  await settle();
  void change(sam, { payee: "Sam’s" });
  await settle();

  const undoing = jordan.undo("transactions");
  await settle();
  expect(await undoing).toEqual({ done: true, left: [{ what: "cell", by: "sam" }] });
  expect(rowOf(sam)).toMatchObject({ payee: "Sam’s", amount: 500 });

  const again = jordan.undo("transactions");
  await settle();
  expect(await again).toMatchObject({ done: false, left: [{ what: "row", by: "sam" }] });
  expect(rowOf(sam)).toBeDefined();
  expect(jordan.store.getState().canUndo).toEqual([]);
});

test("what the app adds to an edit by itself is undone and redone with that edit", async () => {
  const jordan = await join("jordan");
  void add(jordan);
  await settle();
  void change(jordan, { payee: "Tea" });
  await settle();
  const later = { ...coffee, id: "019a0000-0000-7000-8000-000000000002" };
  void jordan.save([{ op: "create", kind: "transaction", id: later.id, record: later }]);
  await settle();
  const patch = { amount: 800 };
  void jordan.save([{ op: "update", kind: "transaction", id: ID, patch }], { partOf: "payee" });
  await settle();

  void jordan.undo("transactions");
  await settle();
  expect(jordan.store.getState().records.transaction.has(later.id)).toBe(false);
  expect(rowOf(jordan)).toMatchObject({ payee: "Tea", amount: 800 });
  void jordan.undo("transactions");
  await settle();
  expect(rowOf(jordan)).toEqual(coffee);
  void jordan.redo("transactions");
  await settle();
  expect(rowOf(jordan)).toMatchObject({ payee: "Tea", amount: 800 });
});

test("waiting to be connected doesn’t keep a household open", async () => {
  const jordan = await join("jordan");
  const onLive = vi.fn();
  jordan.onLive(onLive);
  for (const socket of [...server.sockets]) socket.drop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(onLive).toHaveBeenCalledTimes(1);
  jordan.stop();
  expect(jordan.store.getState().status).toBe("connecting");
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(server.sockets.size).toBe(0);
  expect(onLive).toHaveBeenCalledTimes(1);
});

test("redo puts it back, until there’s a new edit", async () => {
  const jordan = await join("jordan");
  void add(jordan);
  await settle();
  void change(jordan, { amount: 700 });
  await settle();
  void jordan.undo("transactions");
  await settle();
  expect(rowOf(jordan)?.amount).toBe(500);
  void jordan.redo("transactions");
  await settle();
  expect(rowOf(jordan)?.amount).toBe(700);
  void jordan.undo("transactions");
  await settle();
  void change(jordan, { payee: "Tea" });
  await settle();
  expect(jordan.store.getState().canRedo).toEqual([]);
});

test("a disconnected household stays readable but rejects new edits and undo", async () => {
  const unsaved = memory();
  const jordan = await join("jordan", { unsaved });
  await add(jordan);
  for (const socket of [...server.sockets]) socket.drop();
  expect(await change(jordan, { payee: "Offline" })).toMatchObject({
    saved: false,
    refused: [{ reason: "offline" }],
  });
  expect(await jordan.undo("transactions")).toBeNull();
  expect(jordan.store.getState()).toMatchObject({ status: "connecting", unsaved: 0 });
  expect(rowOf(jordan)).toEqual(coffee);
  expect(unsaved.read()).toEqual([]);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(server.log).toHaveLength(1);
  await jordan.undo("transactions");
  expect(rowOf(jordan)).toBeUndefined();
});

function memory() {
  let kept = "[]";
  return {
    read: (): UnsavedCommit[] => JSON.parse(kept),
    write: (commits: UnsavedCommit[]) => {
      kept = JSON.stringify(commits);
      return true;
    },
    onRefused: vi.fn(),
  };
}

test("an offline undo cannot queue behind a disconnected undo", async () => {
  const client = await join("jordan");
  await add(client);
  await change(client, { amount: 700 });
  server.isLosingAnswers = true;
  const first = client.undo("transactions");
  await settle();
  for (const socket of [...server.sockets]) socket.drop();
  const second = client.undo("transactions");
  server.isLosingAnswers = false;
  await vi.advanceTimersByTimeAsync(5000);
  expect(await first).toMatchObject({ done: true });
  expect(await second).toBeNull();
  expect(rowOf(client)).toEqual(coffee);
});

test("an interrupted delete identifies the missing record and stays visible if removal fails", async () => {
  const unsaved = memory();
  const before = await join("jordan", { unsaved });
  await add(before);
  server.isLosingAnswers = true;
  void before.save([{ op: "delete", kind: "transaction", id: ID }]);
  await settle();
  before.stop();
  server.epoch = "restored";
  const after = await join("jordan", {
    unsaved: { ...unsaved, write: (commits, removeId) => !removeId && unsaved.write(commits) },
  });
  const [held] = after.store.getState().review;
  if (!held) throw new Error("Missing delete");
  const text = describeCommit(held, after.store.getState().records);
  expect(text).toContain("No matching record");
  expect(text).toContain("Coffee");
  const restored = {
    ...after.store.getState().records,
    transaction: new Map([[ID, { ...coffee, amount: 700 }]]),
  };
  expect(describeCommit(held, restored)).toContain("7.00 → 5.00");
  expect(describeCommit(held, null)).not.toContain("No matching record");
  expect(after.discardReviewed(held.commitId)).toBe(false);
  expect(after.store.getState().review).toEqual([held]);
});

test("an interrupted save survives restarting the app in the same epoch", async () => {
  const unsaved = memory();
  const before = await join("jordan", { unsaved });
  server.isLosingAnswers = true;
  void add(before);
  await settle();
  void change(before, { payee: "Tea" });
  void before.save([{ op: "delete", kind: "transaction", id: "gone" }]);
  before.stop();

  expect(unsaved.read().map((commit) => commit.epoch)).toEqual(["one", "one", "one"]);
  server.isLosingAnswers = false;
  const after = await join("jordan", { unsaved });
  expect(after.store.getState()).toMatchObject({ status: "live", unsaved: 0 });
  expect(rowOf(after)?.payee).toBe("Tea");
  expect(server.log).toHaveLength(2);
  expect(unsaved.onRefused).toHaveBeenCalledTimes(1);
  expect(unsaved.read()).toEqual([]);
});

test("closing before the epoch is confirmed leaves the save for review even on the original database", async () => {
  const unsaved = memory();
  const before = await join("jordan", { unsaved });
  void add(before);
  before.stop();
  server.refusedTokens.add("jordan");
  const checking = await join("jordan", { unsaved });
  expect(checking.store.getState().status).toBe("refused");
  checking.stop();
  server.refusedTokens.clear();
  const commit = vi.spyOn(server, "commit");
  const after = await join("jordan", { unsaved });
  expect(after.store.getState().review).toHaveLength(1);
  expect(commit).not.toHaveBeenCalled();
});

test("waits for a durable pause before checking the epoch and stays held if later writes fail", async () => {
  const unsaved = memory();
  const before = await join("jordan", { unsaved });
  server.isLosingAnswers = true;
  void add(before);
  before.stop();
  const commit = vi.spyOn(server, "commit");
  server.epoch = "restored";
  const write = vi.fn<typeof unsaved.write>(() => false);
  const after = await join("jordan", { unsaved: { ...unsaved, write } });
  expect(after.store.getState().status).toBe("connecting");
  expect(unsaved.read()[0]?.epoch).toBe("one");
  write.mockImplementationOnce(unsaved.write);
  await vi.advanceTimersByTimeAsync(5000);
  expect(after.store.getState().review).toHaveLength(1);
  expect(unsaved.read()[0]?.epoch).toBeUndefined();
  after.stop();
  server.epoch = "one";
  const reopened = await join("jordan", { unsaved });
  expect(reopened.store.getState().review).toHaveLength(1);
  expect(commit).not.toHaveBeenCalled();
});

test("an offline reimbursement update identifies both original transactions", () => {
  const deposit = {
    ...coffee,
    id: "refund",
    date: "2026-12-02",
    payee: "Jordan",
    type: "income" as const,
  };
  const link = { id: "link", expenseId: coffee.id, depositId: deposit.id, amount: 250 };
  const details = reviewDetails(
    [{ op: "update", kind: "reimbursement", id: link.id, patch: { amount: 300 } }],
    {
      ...noRecords(),
      transaction: new Map([
        [coffee.id, coffee],
        [deposit.id, deposit],
      ]),
      reimbursement: new Map([[link.id, link]]),
    },
  );
  expect(details.originalLabels?.[0]).toContain("expense · 2026-12-01 · Coffee");
  expect(details.originalLabels?.[0]).toContain("deposit · 2026-12-02 · Jordan");
});

test("a phone can review and explicitly discard a held save before the first load finishes", async () => {
  const unsaved = memory();
  const client = await join("jordan", { unsaved });
  void add(client);
  client.stop();
  server.epoch = "restored";
  server.isLosingLoads = true;
  const paused = await join("jordan", { unsaved });
  expect(paused.store.getState()).toMatchObject({
    status: "connecting",
    loaded: false,
    unsaved: 1,
  });
  const [held] = paused.store.getState().review;
  if (!held) throw new Error("The held copy should be visible before loading finishes");
  expect(describeCommit(held, null)).toContain("Coffee");
  paused.stop();
  server.isUp = false;
  const reopened = await join("jordan", { unsaved });
  expect(reopened.store.getState().review.map((c) => c.commitId)).toEqual([held.commitId]);
  expect(reopened.discardReviewed(held.commitId)).toBe(false);
  expect(reopened.abandonReviewed(held.commitId)).toBe(true);
  expect(unsaved.read()).toEqual([]);
  expect(server.log).toHaveLength(0);
});

test("only explicit abandonment can remove a tab's held copy during an outage", async () => {
  const client = await join("jordan");
  server.isLosingAnswers = true;
  void add(client);
  for (const socket of [...server.sockets]) socket.drop();
  server.epoch = "restored";
  await vi.advanceTimersByTimeAsync(5000);
  const [held] = client.store.getState().review;
  if (!held) throw new Error("Expected a held copy");
  expect(client.abandonReviewed(held.commitId)).toBe(false);
  for (const socket of [...server.sockets]) socket.drop();
  expect(client.discardReviewed(held.commitId)).toBe(false);
  expect(client.abandonReviewed(held.commitId)).toBe(true);
  expect(client.store.getState().unsaved).toBe(0);
});

test("a restore holds an unconfirmed edit without changing the restored records", async () => {
  const unsaved = memory();
  const jordan = await join("jordan", { unsaved });
  await add(jordan);
  const backup = new Map(server.rows);
  server.isLosingAnswers = true;
  const saving = change(jordan, { amount: 900 });
  await settle();
  expect(server.log).toHaveLength(2);
  for (const socket of [...server.sockets]) socket.drop();
  server.epoch = "restored";
  server.rows = backup;
  server.log.pop();
  server.answers.clear();
  server.isLosingAnswers = false;
  const commit = vi.spyOn(server, "commit");
  await vi.advanceTimersByTimeAsync(5000);
  expect(await saving).toMatchObject({ saved: false, refused: [{ reason: "review" }] });
  expect(commit).not.toHaveBeenCalled();
  expect(rowOf(jordan)).toEqual(coffee);
  expect(jordan.store.getState()).toMatchObject({
    status: "live",
    unsaved: 1,
    canUndo: [],
    review: [{ edits: [{ patch: { amount: 900 } }] }],
  });
  await change(jordan, { payee: "New" });
  await jordan.undo("transactions");
  expect(rowOf(jordan)).toEqual(coffee);
  expect(unsaved.read()).toHaveLength(1);
  jordan.stop();
  server.epoch = "one";
  const reopened = await join("jordan", { unsaved });
  expect(rowOf(reopened)).toEqual(coffee);
  const [held] = reopened.store.getState().review;
  if (!held) throw new Error("The edit should still be here");
  const offline = describeCommit(held, null);
  expect(offline).toContain("Original record · 2026-12-01 · Coffee · 5.00");
  expect(offline).toContain("amount  9.00");
  expect(offline).not.toContain("→");
  reopened.discardReviewed(held.commitId);
  expect(unsaved.read()).toEqual([]);
  expect(reopened.store.getState()).toMatchObject({ unsaved: 0, review: [] });
  expect(unsaved.onRefused).not.toHaveBeenCalled();
});

test("a phone checks each saved epoch on first connection, including edits from older apps", async () => {
  const unsaved = memory();
  const before = await join("jordan", { unsaved });
  void add(before);
  before.stop();
  const [pending] = unsaved.read();
  if (!pending) throw new Error("No interrupted save");
  const { epoch: _, ...legacy } = pending;
  unsaved.write([
    legacy,
    { ...pending, commitId: "other" },
    { ...pending, commitId: "current", epoch: "two" },
  ]);
  server.epoch = "two";
  const after = await join("jordan", { unsaved });
  expect(server.log.map((set) => set.commitId)).toEqual(["current"]);
  expect(after.store.getState().review.map((c) => c.commitId)).toEqual([pending.commitId, "other"]);
  expect(unsaved.read()).toHaveLength(2);
});

test("an edit whose answer got lost isn’t saved twice", async () => {
  const jordan = await join("jordan");
  server.isLosingAnswers = true;
  const saving = add(jordan);
  await settle();
  for (const socket of [...server.sockets]) socket.drop();
  server.isLosingAnswers = false;
  await vi.advanceTimersByTimeAsync(5000);
  expect(await saving).toEqual({ saved: true, refused: [] });
  expect(server.log).toHaveLength(1);
  expect(rowOf(jordan)).toEqual(coffee);
});

test("a refused edit goes back to how it was", async () => {
  const [jordan, sam] = [await join("jordan"), await join("sam")];
  void add(jordan);
  await settle();
  const deleting = sam.save([{ op: "delete", kind: "transaction", id: ID }]);
  const saving = change(jordan, { payee: "Too late" });
  await settle();
  await deleting;
  const { saved, refused } = await saving;
  expect(saved).toBe(false);
  expect(refused[0]?.errors[0]?.code).toBe(pb.Error_Code.NOT_FOUND);
  expect(rowOf(jordan)).toBeUndefined();
});

test("a missed update is fetched", async () => {
  const [jordan, sam] = [await join("jordan"), await join("sam")];
  const [, socket] = [...server.sockets];
  const receive = socket?.receive.bind(socket);
  if (!socket || !receive) throw new Error("Sam isn't connected");
  void add(jordan);
  socket.receive = () => {};
  await settle();
  socket.receive = receive;
  void change(jordan, { amount: 900 });
  await settle();
  expect(rowOf(sam)?.amount).toBe(900);
});

test("a saved edit settles when everything is loaded again instead of the changes since", async () => {
  const [jordan, sam] = [await join("jordan"), await join("sam")];
  await add(jordan);
  const [, socket] = [...server.sockets];
  const receive = socket?.receive.bind(socket);
  if (!socket || !receive) throw new Error("Sam isn't connected");
  socket.receive = () => {};
  await change(jordan, { amount: 900 });
  socket.receive = receive;
  server.isForgetful = true;
  const saving = change(sam, { payee: "Tea" });
  await settle();
  expect(sam.store.getState()).toMatchObject({ status: "live", unsaved: 0 });
  expect(await saving).toEqual({ saved: true, refused: [] });
  expect(rowOf(sam)).toMatchObject({ payee: "Tea", amount: 900 });
});

test("the token is renewed without reconnecting, and the role can change with it", async () => {
  let asked = 0;
  const client = await join("jordan", {
    getAccess: () => ({ url: "ws://test/ws", token: `token ${++asked}`, serverKey: null }),
    renewEveryMs: 60_000,
  });
  const sockets = [...server.sockets];
  expect(client.store.getState().role).toBe("editor");
  await vi.advanceTimersByTimeAsync(121_000);
  expect(server.renewed).toEqual(["token 2", "token 3"]);
  expect([...server.sockets]).toEqual(sockets);
  expect(client.store.getState()).toMatchObject({ role: "viewer", status: "live" });
});

test("today is the server's, also after the household moved to another time zone", async () => {
  vi.setSystemTime(new Date("2026-07-02T04:58:00Z"));
  server.clock = [{ utcOffsetSeconds: -5 * 3600 }];
  server.timeZone = "Etc/GMT+5";
  await join("jordan", { renewEveryMs: 60_000 });
  expect(todayISO()).toBe("2026-07-01");
  server.clock = [{ utcOffsetSeconds: -4 * 3600 }];
  server.timeZone = "Etc/GMT+4";
  await vi.advanceTimersByTimeAsync(61_000);
  expect(todayISO()).toBe("2026-07-02");
  expect(householdClock.getState().timeZone).toBe("Etc/GMT+4");
});

test("a refused token is replaced once, because a changed role ends it early", async () => {
  let asked = 0;
  const getAccess = vi.fn(() => ({ url: "ws://test/ws", token: `${++asked}`, serverKey: null }));
  server.refusedTokens.add("1");
  const client = await join("jordan", { getAccess });
  expect(client.store.getState()).toMatchObject({ status: "live", outage: "none" });
  expect(getAccess.mock.calls).toEqual([[{ isRefused: false }], [{ isRefused: true }]]);

  for (const token of ["3", "4"]) server.refusedTokens.add(token);
  for (const socket of server.sockets) socket.drop();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(client.store.getState()).toMatchObject({ status: "refused", refusal: "bad-token" });
  expect(getAccess).toHaveBeenCalledTimes(4);
});

test("says when the server is too old, before asking it for anything", async () => {
  server.protocol = 0;
  const client = await join("jordan");
  expect(client.store.getState()).toMatchObject({ status: "refused", refusal: "server-too-old" });
  expect(server.sockets.size).toBe(0);
  server.protocol = PROTOCOL;
  client.retry();
  await settle();
  expect(client.store.getState()).toMatchObject({ status: "live", refusal: null });
});

test("another home server’s key only counts once the app connects to it", async () => {
  const another = new Uint8Array(32).fill(1);
  let serverKey: Uint8Array | null = null;
  const client = await join("jordan", {
    getAccess: () => ({ url: "ws://test/ws", token: "jordan", serverKey }),
    renewEveryMs: 60_000,
  });
  serverKey = another;
  await vi.advanceTimersByTimeAsync(61_000);
  expect(server.renewed).toHaveLength(1);
  expect(client.serverKey).toBeNull();

  vi.spyOn(FakeSocket.prototype, "send").mockReturnValue(undefined);
  for (const socket of [...server.sockets]) socket.drop();
  await vi.advanceTimersByTimeAsync(1000);
  expect(client.serverKey).toBe(another);
});

test("a late answer to an earlier attempt doesn’t close the connection", async () => {
  let refuse = () => {};
  const getAccess = vi.fn(async () => ({ url: "ws://test/ws", token: "jordan", serverKey: null }));
  getAccess.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        refuse = () => reject(new AccessRefused("signed-out"));
      }),
  );
  const client = await join("jordan", { getAccess });
  client.retry();
  await settle();
  expect(client.store.getState().status).toBe("live");
  refuse();
  await settle();
  expect(client.store.getState().status).toBe("live");
});

test("it only tries again after losing access if that could help", async () => {
  const removed = vi.fn(() => Promise.reject(new AccessRefused("no-access")));
  const client = await join("jordan", { getAccess: removed });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(client.store.getState()).toMatchObject({ status: "refused", refusal: "no-access" });
  expect(removed).toHaveBeenCalledOnce();

  const offline = vi.fn(() => Promise.reject(new Error("offline")));
  await join("sam", { getAccess: offline });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(offline.mock.calls.length).toBeGreaterThan(5);
});

test("balances can be asked for again whenever they may have changed", async () => {
  const [jordan, sam] = [await join("jordan"), await join("sam")];
  server.balances.set("a", 1250n);
  const asking = fetchBalances(sam);
  await settle();
  expect((await asking).accounts.get("a")?.amount).toBe(1250);

  const { reportsVersion } = sam.store.getState();
  void add(jordan);
  await settle();
  expect(sam.store.getState().reportsVersion).toBeGreaterThan(reportsVersion);
});

test("asking for balances fails when the connection is lost", async () => {
  const jordan = await join("jordan");
  server.isLosingAnswers = true;
  const asking = expect(fetchBalances(jordan)).rejects.toThrow();
  await settle();
  for (const socket of [...server.sockets]) socket.drop();
  await asking;
});

test("setting up accounts isn’t something to undo", async () => {
  const jordan = await join("jordan");
  await Promise.all([add(jordan), settle()]);
  const record: Account = {
    id: "a",
    name: "A",
    type: "cash",
    currency: "CAD",
    institution: "",
    last4: "",
    ownerId: null,
    startOn: "2026-12-01",
    startBalance: 0,
    creditLimit: null,
    interestRate: null,
    disabledOn: null,
  };
  await Promise.all([jordan.save([{ op: "create", kind: "account", id: "a", record }]), settle()]);
  await Promise.all([jordan.undo("transactions"), settle()]);
  expect(jordan.store.getState().records.account.has("a")).toBe(true);
  expect(rowOf(jordan)).toBeUndefined();
});

test("tells the server which page is on screen", async () => {
  let page: Page | null = "transactions";
  let onChange = () => {};
  const subscribe = (listener: () => void) => {
    onChange = listener;
    return () => {};
  };
  await join("jordan", { page: { read: () => page, subscribe } });
  expect(server.places).toMatchObject([{ page: pb.Page.TRANSACTIONS }]);
  page = "accounts";
  onChange();
  await vi.advanceTimersByTimeAsync(1000);
  expect(server.places.at(-1)).toMatchObject({ page: pb.Page.ACCOUNTS });
});

test("on a phone, it disconnects in the back and catches up in the front", async () => {
  const device = new TestDevice();
  device.sleepsInBack = true;
  const [jordan, sam] = [await join("jordan", { device }), await join("sam")];
  device.move("back");
  await vi.advanceTimersByTimeAsync(120_000);
  expect(server.sockets.size).toBe(1);
  expect(jordan.store.getState()).toMatchObject({ loaded: true, outage: "none" });
  void add(sam);
  await settle();
  device.move("front");
  await settle();
  expect(jordan.store.getState().status).toBe("live");
  expect(rowOf(jordan)).toEqual(coffee);
});

test("on a phone, unsaved edits keep it connected in the back until they’re saved", async () => {
  const device = new TestDevice();
  device.sleepsInBack = true;
  const jordan = await join("jordan", { device });
  void add(jordan);
  device.move("back");
  expect(server.sockets.size).toBe(1);
  await settle();
  expect(jordan.store.getState().unsaved).toBe(0);
  expect(server.log).toHaveLength(1);
  expect(server.sockets.size).toBe(0);

  expect((await change(jordan, { payee: "Too late" })).saved).toBe(false);
  expect(server.log).toHaveLength(1);
  expect(server.sockets.size).toBe(0);
});

test("on a phone, edits that got cut off in the back are saved once it’s in front", async () => {
  const device = new TestDevice();
  device.sleepsInBack = true;
  const jordan = await join("jordan", { device });
  void add(jordan);
  server.isUp = false;
  for (const socket of [...server.sockets]) socket.drop();
  device.move("back");
  await vi.advanceTimersByTimeAsync(120_000);
  expect(jordan.store.getState()).toMatchObject({ unsaved: 1, outage: "long" });
  server.isUp = true;
  device.move("front");
  expect(jordan.store.getState().outage).toBe("none");
  await settle();
  expect(jordan.store.getState()).toMatchObject({ status: "live", unsaved: 0 });
  expect(server.log).toHaveLength(1);
});
