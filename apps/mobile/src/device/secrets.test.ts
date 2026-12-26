import { beforeEach, expect, test, vi } from "vitest";
import { secrets } from "./secrets";

const phone = vi.hoisted(() => ({
  keychain: new Map<string, string>(),
  files: new Map<string, number>(),
  isFull: false,
  fillsUp: false,
}));

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItem: (key: string) => phone.keychain.get(key) ?? null,
  setItem(key: string, value: string) {
    phone.keychain.set(key, value);
    phone.isFull ||= phone.fillsUp;
  },
}));
vi.mock("expo-file-system", () => ({
  File: class {
    constructor(
      _folder: string,
      public name: string,
    ) {}
    get exists() {
      return phone.files.has(this.name);
    }
    get size() {
      return phone.files.get(this.name) ?? 0;
    }
    writeSync = (bytes: Uint8Array) =>
      phone.files.set(this.name, phone.isFull ? bytes.length / 2 : bytes.length);
    delete = () => phone.files.delete(this.name);
  },
  Paths: { document: "" },
}));

beforeEach(() => {
  phone.isFull = false;
  phone.fillsUp = false;
});

test("says so when a full phone may not have saved something", () => {
  secrets.keep("device", "key");
  expect(secrets.get("device")).toBe("key");
  phone.isFull = true;
  expect(() => secrets.keep("device", "another")).toThrow();
  expect(secrets.get("device")).toBe("key");

  phone.isFull = false;
  phone.fillsUp = true;
  expect(() => secrets.keep("device", "another")).toThrow();
  expect(phone.files.size).toBe(0);
  expect(() => secrets.get("device")).toThrow();
  phone.isFull = false;
  phone.fillsUp = false;
  expect(secrets.get("device")).toBe("another");
  phone.isFull = true;
  expect(secrets.get("device")).toBe("another");
});
