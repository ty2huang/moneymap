import { beforeEach, expect, test, vi } from "vitest";

const phone = vi.hoisted(() => ({
  files: new Map<string, string>(),
  keychain: new Map<string, string>(),
  isKeychainStuck: false,
  isFileStuck: false,
  isFull: false,
  isFileUnreadable: false,
}));

vi.mock("../device/secrets", () => {
  const set = (key: string, value: string) => {
    if (phone.isKeychainStuck) throw new Error("The keychain can't be used");
    phone.keychain.set(key, value);
  };
  return {
    secrets: {
      get: (key: string) => phone.keychain.get(key) || null,
      set,
      remove: (key: string) => set(key, ""),
    },
  };
});

vi.mock("expo-file-system", () => ({
  File: class {
    constructor(
      _folder: string,
      public name: string,
    ) {}
    get exists() {
      return phone.files.has(this.name);
    }
    textSync() {
      if (phone.isFileUnreadable) throw new Error("The file can't be read");
      return phone.files.get(this.name);
    }
    writeSync = (text: string) =>
      phone.files.set(this.name, phone.isFull ? text.slice(0, 10) : text);
    delete() {
      if (phone.isFileStuck) throw new Error("The file can't be deleted");
      phone.files.delete(this.name);
    }
  },
  Paths: { document: "" },
}));

// As when the app starts.
async function start() {
  vi.resetModules();
  return import("./session");
}

beforeEach(() => {
  phone.files.clear();
  phone.keychain.clear();
  phone.isKeychainStuck = false;
  phone.isFileStuck = false;
  phone.isFull = false;
  phone.isFileUnreadable = false;
});

test("keeps someone signed in until they sign out", async () => {
  (await start()).beginSession("jordan");
  const next = await start();
  expect(next.session.getState().token).toBe("jordan");
  expect(next.endSession()).toBe(true);
  expect(next.session.getState().token).toBeNull();
  expect((await start()).session.getState().token).toBeNull();
  expect(phone.keychain.get("session")).toBe("");
});

test("doesn't sign someone in again if the keychain couldn't forget them", async () => {
  const first = await start();
  first.beginSession("jordan");
  phone.isKeychainStuck = true;
  expect(first.endSession()).toBe(true);
  expect((await start()).session.getState().token).toBeNull();
  phone.isKeychainStuck = false;
  await start();
  expect(phone.keychain.get("session")).toBe("");
});

test("doesn't open the session of whoever was signed in before", async () => {
  const first = await start();
  first.beginSession("jordan");
  first.beginSession("sam");
  // On a full phone, Android's keychain can still have the old one after the app ends.
  phone.keychain.set("session", "jordan");
  expect((await start()).session.getState().token).toBeNull();
});

test.each(["isFull", "isFileUnreadable"] as const)(
  "only signs someone in if the phone will remember it: %s",
  async (problem) => {
    const { beginSession, session } = await start();
    phone[problem] = true;
    expect(() => beginSession("jordan")).toThrow();
    expect(session.getState().token).toBeNull();
    phone[problem] = false;
    expect((await start()).session.getState().token).toBeNull();
  },
);

test("says so if someone may be signed in again", async () => {
  const { beginSession, endSession } = await start();
  beginSession("jordan");
  phone.isFileStuck = true;
  expect(endSession()).toBe(false);
});
