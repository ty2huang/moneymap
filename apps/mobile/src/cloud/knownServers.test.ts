import { expect, test, vi } from "vitest";
import { knownServers } from "./knownServers";

const { secrets, toast } = vi.hoisted(() => ({
  secrets: { get: vi.fn(), set: vi.fn() },
  toast: vi.fn(),
}));
vi.mock("../device/secrets", () => ({ secrets }));
vi.mock("../ui/toast", () => ({ toast }));

test("says once that the keychain can't be used, while the app keeps trying", () => {
  secrets.get.mockReturnValue(null);
  secrets.set.mockImplementation(() => {
    throw new Error("The keychain is broken");
  });
  for (let i = 0; i < 3; i++) {
    expect(knownServers.get("home")).toBeNull();
    expect(() => knownServers.set("home", "key")).toThrow();
  }
  expect(toast).toHaveBeenCalledTimes(1);
});
