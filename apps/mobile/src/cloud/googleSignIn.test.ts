import { beforeEach, expect, test, vi } from "vitest";
import { finishSignIn, signingIn } from "./googleSignIn";

const { keychain, postAuth, beginSession } = vi.hoisted(() => ({
  keychain: new Map<string, string>(),
  postAuth: vi.fn(),
  beginSession: vi.fn(),
}));

vi.mock("../device/build", () => ({ APP_ID: "app", CLOUD: "https://cloud.test" }));
vi.mock("../device/secrets", () => ({
  secrets: {
    get: (key: string) => keychain.get(key) ?? null,
    set: (key: string, value: string) => keychain.set(key, value),
    remove: (key: string) => keychain.delete(key),
  },
}));
vi.mock("./api", () => ({ postAuth }));
vi.mock("./session", () => ({ beginSession }));
vi.mock("expo-linking", () => ({}));
vi.mock("expo-web-browser", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));

beforeEach(() => {
  keychain.set("signing-in", "secret");
  postAuth.mockReset().mockResolvedValue({ status: 200, body: '{"token":"jordan"}' });
  beginSession.mockReset();
});

test("signs in with the first code that comes back", async () => {
  await Promise.all([
    finishSignIn("app://signed-in?code=one"),
    finishSignIn("app://signed-in?code=one"),
  ]);
  expect(postAuth.mock.calls).toEqual([["phone/session", { code: "one", secret: "secret" }]]);
  expect(beginSession).toHaveBeenCalledWith("jordan");
  expect(signingIn.getState()).toEqual({ isBusy: false, problem: null });
});

test("still waits for the cloud's answer after an address from another app", async () => {
  await finishSignIn("app://signed-in:x");
  await finishSignIn("app://signed-in");
  expect(signingIn.getState().isBusy).toBe(false);
  await finishSignIn("app://signed-in?code=one");
  expect(beginSession).toHaveBeenCalledWith("jordan");
});

test("says so if the person wasn't let in", async () => {
  await finishSignIn("app://signed-in?error=access_denied");
  expect(postAuth).not.toHaveBeenCalled();
  expect(signingIn.getState()).toEqual({ isBusy: false, problem: "refused" });
});
