import { expect, test, vi } from "vitest";
import {
  apiFor,
  apiWith,
  callWorker,
  codeOf,
  comeBackFromGoogle,
  cookiesOf,
  query,
  signIn,
} from "./helpers";

const APP = "io.github.ty2huang.moneymap";
const base64url = (bytes: Uint8Array) =>
  bytes.toBase64({ alphabet: "base64url", omitPadding: true });

async function newSecret() {
  const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return { secret, challenge: base64url(new Uint8Array(hash)) };
}

const open = (query: Record<string, string>, cookie = "") =>
  callWorker(`/api/auth/phone/sign-in?${new URLSearchParams(query)}`, {
    headers: { Cookie: cookie },
  });

async function codeFor(challenge: string, name = "Jordan Lee") {
  const start = await open({ app: APP, challenge });
  const google = new URL(start.headers.get("Location") ?? "");
  const { email, back } = await comeBackFromGoogle(name, google, cookiesOf(start));
  const app = new URL(back.headers.get("Location") ?? "");
  return { email, google, back, app, code: app.searchParams.get("code") ?? "" };
}

const trade = (code: string, secret: string) =>
  callWorker("/api/auth/phone/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, secret }),
  });

const withToken = (token: string) => ({ Authorization: `Bearer ${token}` });

async function sessionsOf(email: string) {
  const rows = await query(
    "SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = $1",
    [email],
  );
  return rows.length;
}

test("signs the phone app in through the browser, which stays signed out", async () => {
  const { secret, challenge } = await newSecret();
  const { email, google, back, app, code } = await codeFor(challenge);
  expect(google.origin).toBe("https://accounts.google.com");
  expect(google.searchParams.get("redirect_uri")).toBe(
    "https://moneymap.test/api/auth/callback/google",
  );
  expect(app.href).toBe(`${APP}://signed-in?code=${code}`);
  // One that never gets to the app would stay for 30 days.
  expect(await sessionsOf(email)).toBe(0);
  expect(back.headers.getSetCookie()).toEqual([]);
  expect(back.headers.get("set-auth-token")).toBeNull();

  const answer = await trade(code, secret);
  expect(answer.headers.get("Cache-Control")).toContain("no-store");
  expect(answer.headers.getSetCookie()).toEqual([]);
  const { token } = (await answer.json()) as { token: string };
  expect((await apiWith(withToken(token)).users.getMe({})).user).toMatchObject({
    name: "Jordan Lee",
    email,
  });
  expect((await trade(code, secret)).status).toBe(401);
  expect(await sessionsOf(email)).toBe(1);

  const [unsigned = ""] = token.split(".");
  expect(await codeOf(apiWith(withToken(unsigned)).users.getMe({}))).toBe("Unauthenticated");

  await callWorker("/api/auth/sign-out", {
    method: "POST",
    headers: { ...withToken(token), "Content-Type": "application/json" },
    body: "{}",
  });
  expect(await codeOf(apiWith(withToken(token)).users.getMe({}))).toBe("Unauthenticated");
});

test("a browser that’s signed in stays signed in as the same person", async () => {
  const { cookie, landedOn } = await signIn("Sam Lee");
  // Scripts on the page could read it.
  expect(landedOn.headers.get("set-auth-token")).toBeNull();
  const start = await open({ app: APP, challenge: (await newSecret()).challenge }, cookie);
  const google = new URL(start.headers.get("Location") ?? "");
  const both = `${cookie}; ${cookiesOf(start)}`;
  const { back } = await comeBackFromGoogle("Jordan Lee", google, both);
  expect(back.headers.getSetCookie()).toEqual([]);
  expect((await apiFor(cookie).users.getMe({})).user?.name).toBe("Sam Lee");
});

test("another app that gets hold of the code can’t use it, and ends it", async () => {
  const { secret, challenge } = await newSecret();
  const { code } = await codeFor(challenge);
  expect((await trade(code, (await newSecret()).secret)).status).toBe(401);
  expect((await trade(code, secret)).status).toBe(401);
});

test("only goes back to MoneyMap’s own apps", async () => {
  const { challenge } = await newSecret();
  expect((await open({ app: "com.example.other", challenge })).status).toBe(400);
  expect((await open({ app: APP, challenge: "short" })).status).toBe(400);
});

test("tells the app if someone didn’t go through with it", async () => {
  const start = await open({ app: APP, challenge: (await newSecret()).challenge });
  const state = new URL(start.headers.get("Location") ?? "").searchParams.get("state");
  const back = await callWorker(`/api/auth/callback/google?error=access_denied&state=${state}`, {
    headers: { Cookie: cookiesOf(start) },
  });
  expect(back.headers.get("Location")).toBe(`${APP}://signed-in?error=access_denied`);
});

test("tells the app if the cloud couldn’t finish it", async () => {
  const start = await open({ app: APP, challenge: (await newSecret()).challenge });
  const google = new URL(start.headers.get("Location") ?? "");
  const digest = vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("try later"));
  const { back } = await comeBackFromGoogle("Jordan Lee", google, cookiesOf(start));
  digest.mockRestore();
  expect(back.headers.get("Location")).toBe(`${APP}://signed-in?error=internal_server_error`);
  expect(back.headers.getSetCookie()).toEqual([]);
});
