import { env, exports } from "cloudflare:workers";
import { Role, ServerState } from "@moneymap/contract/cloud";
import { importJWK, jwtVerify } from "jose";
import { expect, test, vi } from "vitest";
import { PairingCode } from "../src/pairingCode";
import {
  apiFor,
  callWorker,
  codeOf,
  connectedComputer,
  HomeComputer,
  NOTHING,
  newHousehold,
  query,
  savedAbout,
  signIn,
} from "./helpers";

test("signs people in with Google, and keeps no pictures or tokens of theirs", async () => {
  const { email, cookie, google, landedOn } = await signIn("Jordan Lee");
  expect(google.origin).toBe("https://accounts.google.com");
  expect(google.searchParams.get("redirect_uri")).toBe(
    "https://moneymap.test/api/auth/callback/google",
  );
  expect(landedOn.headers.get("Location")).toBe("/");
  expect(landedOn.headers.getSetCookie().join()).toMatch(/__Secure-.*HttpOnly.*SameSite=Lax/i);

  const { user, households } = await apiFor(cookie).users.getMe({});
  expect(user).toMatchObject({ name: "Jordan Lee", email });
  expect(households).toEqual([]);

  const picture = () => query("SELECT image FROM users WHERE email = $1", [email]);
  expect(await picture()).toEqual([{ image: null }]);
  const headers = { Cookie: cookie, Origin: env.APP_ORIGIN, "Content-Type": "application/json" };
  const body = JSON.stringify({ image: "https://example.com/me.png" });
  const updated = await callWorker("/api/auth/update-user", { method: "POST", headers, body });
  expect(updated.status).toBe(200);
  expect(await picture()).toEqual([{ image: null }]);

  const [account] = await query(
    "SELECT a.* FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.email = $1",
    [email],
  );
  expect(account).toMatchObject({ access_token: null, refresh_token: null, id_token: null });
});

test("answers nobody who isn't signed in", async () => {
  const api = apiFor();
  expect(await codeOf(api.users.getMe({}))).toBe("Unauthenticated");
  expect(await codeOf(api.households.checkPairingCode({ code: "AAAAAA" }))).toBe("Unauthenticated");
  expect(await codeOf(api.accessTokens.createAccessToken({}))).toBe("Unauthenticated");
});

test("signing out ends the session", async () => {
  const { cookie } = await signIn("Jordan Lee");
  const headers = { Cookie: cookie, Origin: env.APP_ORIGIN, "Content-Type": "application/json" };
  await callWorker("/api/auth/sign-out", { method: "POST", headers, body: "{}" });
  expect(await codeOf(apiFor(cookie).users.getMe({}))).toBe("Unauthenticated");
});

test("pairs a home server with a new household, and lets its owner in", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const computer = await connectedComputer("DEN-PC");
  const code = await computer.pairingCode();

  const typed = ` ${code.slice(0, 3)}-${code.slice(3).toLowerCase()}`;
  expect(await jordan.households.checkPairingCode({ code: typed })).toMatchObject({
    computerName: "DEN-PC",
  });
  const { household } = await jordan.households.createHousehold(newHousehold(typed));
  expect(household).toMatchObject({
    name: "The Lee Household",
    myRole: Role.OWNER,
    server: { label: "Den PC", state: ServerState.ONLINE, version: "1.0.0" },
  });
  const householdId = household?.id ?? "";
  const { household: assigned, tokenKeys } = await computer.next("assignment");
  expect(assigned).toMatchObject({
    id: householdId,
    currency: "CAD",
    timeZone: "UTC",
  });

  expect(await jordan.accessTokens.createAccessToken({ householdId })).toMatchObject({ url: "" });
  computer.send({ case: "address", value: { url: "https://home.example" } });
  await expect
    .poll(async () => (await jordan.accessTokens.createAccessToken({ householdId })).url)
    .toBe("wss://home.example/ws");

  const { accessToken, channelKey } = await jordan.accessTokens.createAccessToken({ householdId });
  expect(channelKey).toEqual(computer.channelKey);
  const x = tokenKeys[0]?.toBase64({ alphabet: "base64url", omitPadding: true }) ?? "";
  const { payload } = await jwtVerify(
    accessToken,
    await importJWK({ kty: "OKP", crv: "Ed25519", x }, "EdDSA"),
    { audience: computer.id },
  );
  const { user } = await jordan.users.getMe({});
  expect(payload).toMatchObject({ sub: user?.id, hid: householdId, role: "owner" });
  expect(Number(payload.exp) - Number(payload.iat)).toBe(600);

  const { members } = await jordan.households.getHousehold({ householdId });
  expect(members).toMatchObject([{ user: { name: "Jordan Lee" }, role: Role.OWNER }]);
});

test("keeps other people out of a household", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const computer = await connectedComputer();
  const { household } = await jordan.households.createHousehold(
    newHousehold(await computer.pairingCode()),
  );
  const householdId = household?.id ?? "";

  const stranger = apiFor((await signIn("Sam Stranger")).cookie);
  expect((await stranger.users.getMe({})).households).toEqual([]);
  expect(await codeOf(stranger.accessTokens.createAccessToken({ householdId }))).toBe("NotFound");
  expect(await codeOf(stranger.households.getHousehold({ householdId }))).toBe("NotFound");
  expect(await codeOf(stranger.households.getHousehold({ householdId: "x" }))).toBe("NotFound");

  await query("UPDATE members SET left_at = now() WHERE household_id = $1", [householdId]);
  expect(await codeOf(jordan.accessTokens.createAccessToken({ householdId }))).toBe("NotFound");
});

test("a pairing code works once, and only while its computer is online", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const computer = await connectedComputer();
  const code = await computer.pairingCode();
  expect(await computer.pairingCode()).toBe(code);

  computer.disconnect();
  await expect.poll(() => codeOf(jordan.households.checkPairingCode({ code }))).toBe("NotFound");
  await computer.connect();
  await computer.next("assignment");

  const both = await Promise.all([
    codeOf(jordan.households.createHousehold(newHousehold(code))),
    codeOf(jordan.households.createHousehold(newHousehold(code))),
  ]);
  expect(both.sort()).toEqual(["NotFound", "worked"]);
  expect((await jordan.users.getMe({})).households).toHaveLength(1);
});

test("a pairing code still works after someone who used it was signed out meanwhile", async () => {
  const removed = apiFor((await signIn("Jordan Lee")).cookie);
  const { user } = await removed.users.getMe({});
  const computer = await connectedComputer();
  const household = newHousehold(await computer.pairingCode());
  const { serverId } = PairingCode.prototype;
  const slow: { serverId: () => Promise<string | null> | string | null } = PairingCode.prototype;
  const looks = vi.spyOn(slow, "serverId").mockImplementationOnce(async function (
    this: PairingCode,
  ) {
    await query("DELETE FROM sessions WHERE user_id = $1", [user?.id ?? ""]);
    return serverId.call(this);
  });
  expect(await codeOf(removed.households.createHousehold(household))).toBe("Unauthenticated");
  looks.mockRestore();
  const back = apiFor((await signIn("Jordan Lee")).cookie);
  expect(await codeOf(back.households.createHousehold(household))).toBe("worked");
});

test("a computer gets a new code after its last one was used in vain", async () => {
  const computer = await connectedComputer();
  const code = await computer.pairingCode();
  await exports.PairingCode.getByName(code).take();
  expect(await computer.pairingCode()).not.toBe(code);
});

test("finishes a pairing that stopped once the database had the household", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const { user } = await jordan.users.getMe({});
  const computer = await connectedComputer();
  const id = crypto.randomUUID();
  await exports.HomeServer.getByName(computer.id).reserve({ id, currency: "CAD", timeZone: "UTC" });
  await query(
    "INSERT INTO households (id, name, currency, server_id, server_label) VALUES ($1, 'H', 'CAD', $2, 'PC')",
    [id, computer.id],
  );
  await query("INSERT INTO members (household_id, user_id, role) VALUES ($1, $2, 'owner')", [
    id,
    user?.id ?? "",
  ]);
  const retry = jordan.households.createHousehold({
    name: "Another",
    currency: "CAD",
    serverLabel: "PC",
    pairingCode: await computer.pairingCode(),
  });
  await expect(retry).rejects.toThrow();
  await jordan.accessTokens.createAccessToken({ householdId: id });
  expect((await computer.next("assignment")).household?.id).toBe(id);
});

test("still lets in a home server from before there was encryption", async () => {
  const old = await HomeComputer.create();
  await old.connect({ channelKey: new Uint8Array() });
  await old.next("assignment");
  expect((await exports.HomeServer.getByName(old.id).info()).channelKey).toHaveLength(0);
});

test("limits guesses at pairing codes", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const answers = [];
  // Counting starts again at each full minute, so the tries can be split over two of them. This is one more than both allow.
  for (let i = 0; i < 2 * 6 + 1; i++) {
    answers.push(await codeOf(jordan.households.checkPairingCode({ code: "222222" })));
  }
  expect(answers.at(0)).toBe("NotFound");
  expect(answers).toContain("ResourceExhausted");
});

test("refuses a household it can't use, and leaves the code for another try", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const computer = await connectedComputer();
  const good = newHousehold(await computer.pairingCode());
  for (const bad of [{ name: "  " }, { name: "x".repeat(81) }, { currency: "EUR" }]) {
    expect(await codeOf(jordan.households.createHousehold({ ...good, ...bad }))).toBe(
      "InvalidArgument",
    );
  }
  expect(await codeOf(jordan.households.createHousehold(good))).toBe("worked");
});

test("a home server has to prove that it has its key, to this cloud", async () => {
  const fooled = await HomeComputer.create();
  await fooled.connect({ origin: "https://look-alike.example" });
  await expect(fooled.next("assignment")).rejects.toThrow("prove who you are first");

  const withoutKey = await HomeComputer.create();
  await withoutKey.connect({ channelKey: new Uint8Array(5) });
  await expect(withoutKey.next("assignment")).rejects.toThrow("prove who you are first");

  const silent = await HomeComputer.create();
  await silent.connect();
  await silent.next("assignment");
  expect((await callWorker("/api/home-servers/not-a-key")).status).toBe(404);
  expect((await callWorker(`/api/home-servers/${silent.id}`)).status).toBe(426);
});

test("ignores addresses that apps shouldn't be sent to", async () => {
  const computer = await connectedComputer();
  const info = () => exports.HomeServer.getByName(computer.id).info();
  for (const url of [
    "http://home.example",
    "javascript:alert(1)",
    "https://home.example/path",
    "nonsense",
  ]) {
    computer.send({ case: "address", value: { url } });
  }
  computer.send({ case: "address", value: { url: "http://127.0.0.1:47822" } });
  await expect.poll(async () => (await info()).address).not.toBe("");
  expect((await info()).address).toBe("http://127.0.0.1:47822");
});

test("a server that stops answering counts as offline", async () => {
  const computer = await connectedComputer();
  const info = () => exports.HomeServer.getByName(computer.id).info();
  expect((await info()).isOnline).toBe(true);
  vi.useFakeTimers({ now: Date.now() + 80_000, toFake: ["Date"] });
  try {
    expect((await info()).isOnline).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test("a computer that lost its connection can come back before the old one is gone", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const computer = await HomeComputer.create();
  await computer.connect({ answersClose: false });
  await computer.next("assignment");
  const { household } = await jordan.households.createHousehold(
    newHousehold(await computer.pairingCode()),
  );
  const householdId = household?.id ?? "";
  await computer.next("assignment");

  await computer.connect();
  expect((await computer.next("assignment")).household?.id).toBe(householdId);
  computer.send({ case: "address", value: { url: "https://home.example" } });
  await expect
    .poll(async () => (await jordan.accessTokens.createAccessToken({ householdId })).url)
    .toBe("wss://home.example/ws");
});

test("a computer that was asleep while its household was deleted has to connect again", async () => {
  const jordan = apiFor((await signIn("Jordan Lee")).cookie);
  const computer = await connectedComputer();
  const { household } = await jordan.households.createHousehold(
    newHousehold(await computer.pairingCode()),
  );
  await computer.next("assignment");
  vi.useFakeTimers({ now: Date.now() + 80_000, toFake: ["Date"] });
  try {
    await exports.HomeServer.getByName(computer.id).release(household?.id ?? "");
  } finally {
    vi.useRealTimers();
  }
  expect((await computer.next("assignment")).household).toBeUndefined();
  await expect.poll(() => computer.closed?.code).toBe(1012);
  await expect.poll(() => savedAbout(computer)).toEqual(NOTHING);
});

test("a computer can disconnect while its household is being created", async () => {
  const computer = await connectedComputer();
  const server = exports.HomeServer.getByName(computer.id);
  const id = crypto.randomUUID();
  await server.reserve({ id, currency: "CAD", timeZone: "UTC" });
  computer.disconnect();
  await expect.poll(async () => (await server.info()).isOnline).toBe(false);
  expect((await savedAbout(computer)).keys).toContain("reservations");
  expect(await server.confirm(id)).toBe(true);
});

test("nothing is kept about a computer that disconnects while its pairing code is made", async () => {
  const computer = await connectedComputer();
  const isGone = Promise.withResolvers<void>();
  const { claim } = PairingCode.prototype;
  const claims = vi.spyOn(PairingCode.prototype, "claim").mockImplementationOnce(async function (
    this: PairingCode,
    ...args
  ) {
    await isGone.promise;
    return await claim.apply(this, args);
  });
  try {
    computer.send({ case: "pairingCodeRequest", value: {} });
    await expect.poll(() => claims.mock.calls.length).toBe(1);
    computer.disconnect();
    await expect.poll(() => savedAbout(computer)).toEqual(NOTHING);
    isGone.resolve();
    await expect.poll(() => claims.mock.settledResults[0]?.type).toBe("fulfilled");
    await exports.HomeServer.getByName(computer.id).info();
    expect(await savedAbout(computer)).toEqual(NOTHING);
  } finally {
    claims.mockRestore();
  }
});

test("ignores what still arrives from a connection that was replaced", async () => {
  const computer = await HomeComputer.create();
  const replaced = await computer.connect({ answersClose: false });
  await computer.next("assignment");
  await computer.connect();
  await computer.next("assignment");
  const address = async () => (await exports.HomeServer.getByName(computer.id).info()).address;

  computer.send({ case: "address", value: { url: "https://new.example" } });
  await expect.poll(address).toBe("https://new.example");
  computer.send({ case: "address", value: { url: "https://old.example" } }, replaced);
  await computer.pairingCode();
  expect(await address()).toBe("https://new.example");
});

test("a connection that's replaced while its proof is checked doesn't close the newer one", async () => {
  const computer = await HomeComputer.create();
  const isReplaced = Promise.withResolvers<void>();
  const verify = crypto.subtle.verify.bind(crypto.subtle);
  const checks = vi.spyOn(crypto.subtle, "verify").mockImplementationOnce(async (...proof) => {
    await isReplaced.promise;
    return await verify(...proof);
  });
  try {
    await computer.connect({ answersClose: false });
    await expect.poll(() => checks.mock.calls.length).toBe(1);
    await computer.connect();
    await computer.next("assignment");
    isReplaced.resolve();
    expect(await checks.mock.results[0]?.value).toBe(true);
    await computer.pairingCode();
  } finally {
    checks.mockRestore();
  }
});
