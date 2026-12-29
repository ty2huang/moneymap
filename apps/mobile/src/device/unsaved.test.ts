import type { UnsavedCommit } from "@moneymap/client/data/client";
import { beforeEach, expect, test, vi } from "vitest";
import { letGoOfUnsaved, unsavedFile } from "./unsaved";

const phone = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  keychain: new Map<string, string>(),
  isFull: false,
  isLocked: false,
  isFolderStuck: false,
  // The names of files that can't be read for now.
  stuckFiles: [] as string[],
  // The app ends before it deletes a file.
  isEnding: false,
}));

vi.mock("./secrets", () => ({
  secrets: {
    get(key: string) {
      if (phone.isLocked) throw new Error("The keychain is locked");
      return phone.keychain.get(key) ?? null;
    },
    set: (key: string, value: string) => phone.keychain.set(key, value),
  },
}));

vi.mock("expo-file-system", () => {
  class File {
    constructor(
      _folder: string,
      public name: string,
    ) {}
    get exists() {
      return phone.files.has(this.name);
    }
    get size() {
      return phone.files.get(this.name)?.length;
    }
    bytesSync() {
      if (phone.stuckFiles.includes(this.name)) throw new Error("The file can't be read");
      return phone.files.get(this.name);
    }
    writeSync(bytes: Uint8Array) {
      if (phone.isFull) throw new Error("The phone is full");
      phone.files.set(this.name, bytes);
    }
    moveSync(to: File) {
      if (to.exists) to.delete();
      phone.files.set(to.name, phone.files.get(this.name) as Uint8Array);
      phone.files.delete(this.name);
      this.name = to.name;
    }
    delete() {
      if (phone.isEnding) throw new Error("The app ended");
      phone.files.delete(this.name);
    }
  }
  class Directory {
    list() {
      if (phone.isFolderStuck) return [];
      return ["signed-in", ...phone.files.keys()].map((name) => new File("", name));
    }
  }
  return { Directory, File, Paths: { document: "" } };
});

const commit = (commitId: string) => ({ commitId, edits: [] }) as unknown as UnsavedCommit;
const onProblem = vi.fn();
const start = (userId = "jordan") => unsavedFile(userId, "h_1", onProblem);
const idsIn = (commits: UnsavedCommit[]) => commits.map(({ commitId }) => commitId);

beforeEach(() => {
  phone.files.clear();
  phone.keychain.clear();
  phone.isFull = false;
  phone.isLocked = false;
  phone.isFolderStuck = false;
  phone.stuckFiles = [];
  phone.isEnding = false;
  onProblem.mockClear();
});

test("keeps a person's edits, encrypted, until they're saved", () => {
  start().write([commit("one"), commit("two")]);
  expect([...phone.files.values()].map(String).join()).not.toContain("one");
  expect(start("sam").read()).toEqual([]);
  const next = start();
  expect(idsIn(next.read())).toEqual(["one", "two"]);
  next.write([commit("two")]);
  expect(phone.files.size).toBe(1);
  expect(idsIn(start().read())).toEqual(["two"]);
  next.write([]);
  expect(phone.files.size).toBe(0);
  expect(onProblem).not.toHaveBeenCalled();
});

test.each(["isFolderStuck", "isLocked"] as const)(
  "doesn't go on without edits that can't be read for now: %s",
  (problem) => {
    start().write([commit("one")]);
    phone[problem] = true;
    expect(() => start().read()).toThrow();
    phone[problem] = false;
    expect(idsIn(start().read())).toEqual(["one"]);
    expect(onProblem).not.toHaveBeenCalled();
  },
);

test("doesn't go on, or let go of damaged edits yet, if another file can't be read for now", () => {
  start().write([commit("one")]);
  start().write([commit("two")]);
  const [damaged, stuck] = [...phone.files.keys()] as [string, string];
  phone.files.get(damaged)?.fill(0, 30);
  phone.stuckFiles = [stuck];
  expect(() => start().read()).toThrow();
  expect(phone.files.size).toBe(2);
  expect(onProblem).not.toHaveBeenCalled();
  phone.stuckFiles = [];
  expect(idsIn(start().read())).toEqual(["two"]);
  expect(onProblem).toHaveBeenLastCalledWith("lost");
});

test("doesn't need a file that a newer one replaces", () => {
  const first = start();
  first.write([commit("one")]);
  phone.stuckFiles = [...phone.files.keys()];
  phone.isEnding = true;
  first.write([commit("one"), commit("two")]);
  expect(phone.files.size).toBe(2);
  expect(idsIn(start().read())).toEqual(["one", "two"]);
});

test("says so if edits are damaged, and then lets go of them", () => {
  start().write([commit("one")]);
  for (const [name, bytes] of phone.files) phone.files.set(name, bytes.fill(0, 30));
  expect(start().read()).toEqual([]);
  expect(onProblem).toHaveBeenLastCalledWith("lost");
  expect(phone.files.size).toBe(0);
});

test("says so if the phone can't keep an edit, and leaves the ones from before", () => {
  start().write([commit("one")]);
  const next = start();
  next.read();
  phone.isFull = true;
  next.write([commit("one"), commit("two")]);
  expect(onProblem).toHaveBeenLastCalledWith("not-kept");
  expect(idsIn(start().read())).toEqual(["one"]);

  expect(next.atRisk()).toBe(1);
  phone.isFull = false;
  expect(next.atRisk()).toBe(0);
  expect(idsIn(start().read())).toEqual(["one", "two"]);
});

test("a failed removal keeps both held copies even when storage recovers", () => {
  const file = start();
  const both = [commit("one"), commit("two")];
  file.write(both);
  phone.isFull = true;
  expect(file.write([commit("two")], "one")).toBe(false);
  expect(onProblem).toHaveBeenCalledExactlyOnceWith("not-removed");
  phone.isFull = false;
  file.atRisk();
  expect(start().read()).toEqual(both);
  expect(file.write([commit("two")], "one")).toBe(true);
  expect(start().read()).toEqual([commit("two")]);
});

test("blocks reconnect until a retryable copy is safely held on disk", () => {
  const held = commit("one");
  const pending = { ...held, epoch: "original" };
  start().write([pending]);
  const file = start();
  expect(file.read()).toEqual([pending]);
  phone.isFull = true;
  expect(file.write([held])).toBe(false);
  expect(file.write([held])).toBe(false);
  expect(onProblem).toHaveBeenCalledExactlyOnceWith("retry-blocked");
  expect(start().read()).toEqual([pending]);
  phone.isFull = false;
  expect(file.write([held])).toBe(true);
  phone.isFull = true;
  expect(file.write([held])).toBe(true);
  expect(start().read()).toEqual([held]);
});

test("has every edit once if the app ends while it replaces a file", () => {
  const first = start();
  first.write([commit("one")]);
  phone.isEnding = true;
  first.write([commit("one"), commit("two")]);
  phone.isEnding = false;
  const next = start();
  expect(idsIn(next.read())).toEqual(["one", "two"]);
  next.write([]);
  expect(phone.files.size).toBe(0);
});

test("doesn't bring back edits that were answered if old files couldn't be deleted", () => {
  const first = start();
  first.write([commit("refused"), commit("two")]);
  phone.isEnding = true;
  first.write([commit("two")]);
  first.write([commit("two"), commit("three")]);
  expect(phone.files.size).toBe(3);
  expect(idsIn(start().read())).toEqual(["two", "three"]);
  first.write([]);
  const next = start();
  expect(next.read()).toEqual([]);
  phone.isEnding = false;
  next.write([]);
  expect(phone.files.size).toBe(0);
  expect(onProblem).not.toHaveBeenCalled();
});

test("lets go of answered edits on a full phone", () => {
  const first = start();
  first.write([commit("one")]);
  phone.isFull = true;
  first.write([]);
  expect(phone.files.size).toBe(0);
  expect(first.atRisk()).toBe(0);
  expect(onProblem).not.toHaveBeenCalled();
});

test("doesn't bring back answered edits if the phone's clock was set back", () => {
  const first = start();
  first.write([commit("refused"), commit("two")]);
  phone.isEnding = true;
  first.write([commit("two")]);
  phone.isEnding = false;
  const [older, newer] = [...phone.files.keys()].sort() as [string, string];
  phone.files.set(older.slice(0, -36), phone.files.get(newer) as Uint8Array);
  phone.files.delete(newer);
  expect(idsIn(start().read())).toEqual(["two"]);
});

test("says how many edits are lost when someone is signed out", () => {
  const file = start();
  file.write([commit("one")]);
  expect(letGoOfUnsaved()).toBe(0);
  const next = start();
  next.read();
  phone.isFull = true;
  next.write([commit("one"), commit("two")]);
  onProblem.mockClear();
  // The phone still has the first one.
  expect(letGoOfUnsaved()).toBe(1);
  expect(onProblem).not.toHaveBeenCalled();
  expect(letGoOfUnsaved()).toBe(0);
});
