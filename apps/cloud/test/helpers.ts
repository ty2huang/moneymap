import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";
import { type Client, Code, ConnectError, createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  CheckedIdentity,
  type DeviceKey,
  signSession,
  startIdentity,
} from "@moneymap/client/identity/identity";
import { inviteKeyOf, newInviteSecret, signJoining } from "@moneymap/client/identity/invite";
import {
  AccessTokenService,
  DeviceKind,
  DeviceService,
  FromServerSchema,
  HouseholdService,
  Role,
  type ToServer,
  ToServerSchema,
  UserService,
} from "@moneymap/contract/cloud";
import { sql } from "drizzle-orm";
import { PgDatabase, PgSelectBase } from "drizzle-orm/pg-core";
import { UnsecuredJWT } from "jose";
import postgres from "postgres";
import { expect, vi } from "vitest";

const ORIGIN = env.APP_ORIGIN;

export async function query(text: string, values: string[]) {
  const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, fetch_types: false });
  return await sql.unsafe(text, values);
}

// Makes a call to the API, and signs the device out as soon as the call has had to take this many turns. The tests'
// database can't have transactions wait for each other, so it's done in the call's own.
export async function whileSigningOut(
  { key }: Pick<Person, "key">,
  call: () => Promise<unknown>,
  turns = 1,
) {
  const { transaction } = PgDatabase.prototype;
  const lock = PgSelectBase.prototype.for;
  let taken = 0;
  const begins = vi.spyOn(PgDatabase.prototype, "transaction");
  const locks = vi.spyOn(PgSelectBase.prototype, "for");
  begins.mockImplementation(function (this: PgDatabase<never>, work, config) {
    return transaction.call(
      this,
      (tx) => {
        locks.mockImplementation(function (this: PgSelectBase<never, never, never>, ...args) {
          const query = lock.apply(this, args);
          const { execute } = query as unknown as { execute: () => Promise<unknown> };
          const andSignOut = async () => {
            const rows = await execute();
            if (++taken === turns) {
              const publicKey = key.publicKey.toHex();
              await tx.execute(sql`delete from sessions using device_sessions
                where id = session_id and public_key = decode(${publicKey}, 'hex')`);
            }
            return rows;
          };
          return Object.assign(query, { execute: andSignOut });
        });
        return work(tx);
      },
      config,
    );
  });
  const code = await codeOf(call());
  begins.mockRestore();
  locks.mockRestore();
  expect(taken).toBeGreaterThanOrEqual(turns);
  return code;
}

export const callWorker = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }));

export interface GoogleAccount {
  id: string;
  name: string;
  email: string;
}

function newGoogleAccount(name: string): GoogleAccount {
  const id = crypto.randomUUID();
  return { id, name, email: `${name.toLowerCase().replace(" ", ".")}.${id}@example.com` };
}

// Goes through the real sign-in, except that Google's answer is made up.
export async function signIn(name: string, account = newGoogleAccount(name)) {
  const start = await callWorker("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ provider: "google", callbackURL: "/" }),
  });
  const { url } = (await start.json()) as { url: string };
  const google = new URL(url);
  const { email, back } = await comeBackFromGoogle(name, google, cookiesOf(start), account);
  return { account, email, cookie: cookiesOf(back), google, landedOn: back };
}

export async function comeBackFromGoogle(
  name: string,
  google: URL,
  cookie: string,
  { id, email } = newGoogleAccount(name),
) {
  const picture = `https://lh3.googleusercontent.com/a/${id}`;
  const idToken = new UnsecuredJWT({ name, email, email_verified: true, picture })
    .setSubject(id)
    .encode();
  const token = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const { url } = new Request(input);
    if (url !== "https://oauth2.googleapis.com/token") throw new Error(`unexpected call: ${url}`);
    return Response.json({ access_token: "google-access", id_token: idToken, expires_in: 3600 });
  });
  try {
    const state = google.searchParams.get("state");
    const back = await callWorker(`/api/auth/callback/google?code=a-code&state=${state}`, {
      headers: { Cookie: cookie },
    });
    return { email, back };
  } finally {
    token.mockRestore();
  }
}

export const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

export interface Api {
  devices: Client<typeof DeviceService>;
  users: Client<typeof UserService>;
  households: Client<typeof HouseholdService>;
  accessTokens: Client<typeof AccessTokenService>;
}

export const apiFor = (cookie = "") => apiWith({ Cookie: cookie });

export function apiWith(headers: Record<string, string>): Api {
  const transport = createConnectTransport({
    baseUrl: `${ORIGIN}/api`,
    fetch: (input, init) => {
      // Workers don't support the redirect setting that browsers get.
      const request = new Request(input, { ...init, redirect: "manual" } as RequestInit);
      for (const [name, value] of Object.entries(headers)) request.headers.set(name, value);
      return exports.default.fetch(request);
    },
  });
  return {
    devices: createClient(DeviceService, transport),
    users: createClient(UserService, transport),
    households: createClient(HouseholdService, transport),
    accessTokens: createClient(AccessTokenService, transport),
  };
}

type FromServer = NonNullable<MessageInitShape<typeof FromServerSchema>["message"]>;
type Case = NonNullable<ToServer["message"]["case"]>;
type ValueOf<C extends Case> = Extract<ToServer["message"], { case: C }>["value"];

// Stands in for MoneyMap Server.
export class HomeComputer {
  readonly id: string;
  readonly channelKey = crypto.getRandomValues(new Uint8Array(32));
  readonly #keys: CryptoKeyPair;
  #socket: WebSocket | undefined;
  #waiting: ToServer["message"][] = [];
  #wake = () => {};
  closed: CloseEvent | undefined;

  private constructor(keys: CryptoKeyPair, id: string) {
    this.#keys = keys;
    this.id = id;
  }

  static async create() {
    const keys = (await crypto.subtle.generateKey("Ed25519", true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const raw = (await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer;
    const id = new Uint8Array(raw).toBase64({ alphabet: "base64url", omitPadding: true });
    return new HomeComputer(keys, id);
  }

  async connect({
    origin = ORIGIN,
    computerName = "Den PC",
    channelKey = this.channelKey,
    canMove = true,
    version = "1.0.0",
    protocol = 1,
    canUpdate = true,
    answersClose = true,
  } = {}) {
    const response = await callWorker(`/api/home-servers/${this.id}`, {
      // Connections are limited per address.
      headers: { Upgrade: "websocket", "CF-Connecting-IP": this.id },
    });
    const socket = response.webSocket;
    if (!socket) throw new Error(`no WebSocket: ${response.status}`);
    this.closed = undefined;
    this.#waiting = [];
    this.#socket = socket;
    socket.binaryType = "arraybuffer";
    socket.addEventListener("message", ({ data }) => {
      this.#waiting.push(fromBinary(ToServerSchema, new Uint8Array(data as ArrayBuffer)).message);
      this.#wake();
    });
    socket.addEventListener("close", (event) => {
      if (this.#socket !== socket) return;
      this.closed = event;
      this.#wake();
    });
    socket.accept({ allowHalfOpen: !answersClose });
    const { nonce } = await this.next("challenge");
    const text = new TextEncoder().encode(`moneymap-home-server\n${origin}\n`);
    const signed = await new Blob([text, new Uint8Array(nonce), channelKey]).arrayBuffer();
    const signature = await crypto.subtle.sign("Ed25519", this.#keys.privateKey, signed);
    this.send({
      case: "proof",
      value: {
        signature: new Uint8Array(signature),
        computerName,
        version,
        channelKey,
        canMove,
        protocol,
        canUpdate,
      },
    });
    return socket;
  }

  send(message: FromServer, socket = this.#socket) {
    socket?.send(toBinary(FromServerSchema, create(FromServerSchema, { message })));
  }

  async next<C extends Case>(wanted: C): Promise<ValueOf<C>> {
    while (!this.#waiting.length && !this.closed) {
      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
    }
    const message = this.#waiting.shift();
    if (message?.case !== wanted) {
      throw new Error(`wanted ${wanted}, got ${message?.case ?? `closed: ${this.closed?.reason}`}`);
    }
    return message.value as ValueOf<C>;
  }

  async pairingCode() {
    this.send({ case: "pairingCodeRequest", value: {} });
    return (await this.next("pairingCode")).code;
  }

  disconnect() {
    this.#socket?.close(1000, "done");
  }
}

export async function connectedComputer(computerName = "Den PC") {
  const computer = await HomeComputer.create();
  await computer.connect({ computerName });
  await computer.next("assignment");
  return computer;
}

export const newHousehold = (pairingCode: string) => ({
  name: "The Lee Household",
  currency: "CAD",
  serverLabel: "Den PC",
  pairingCode,
});

export const codeOf = async (call: Promise<unknown>) => {
  try {
    await call;
  } catch (error) {
    return error instanceof ConnectError ? Code[error.code] : error;
  }
  return "worked";
};

export async function newDeviceKey(): Promise<DeviceKey> {
  const algorithm = { name: "ECDSA", namedCurve: "P-256" };
  const keys = (await crypto.subtle.generateKey(algorithm, false, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer;
  const how = { name: "ECDSA", hash: "SHA-256" };
  return {
    publicKey: new Uint8Array(raw),
    sign: async (data) =>
      new Uint8Array(await crypto.subtle.sign(how, keys.privateKey, new Uint8Array(data))),
  };
}

export async function startOn(
  { devices }: Api,
  key: DeviceKey,
  replaces: Uint8Array = new Uint8Array(),
) {
  const { sessionId } = await devices.getDevices({ deviceKey: key.publicKey });
  await devices.startIdentity({
    statement: await startIdentity(key),
    signature: await signSession(key, sessionId),
    name: "Chrome on Windows",
    kind: DeviceKind.COMPUTER,
    replaces,
  });
}

export async function identityOf({ devices, key }: Person) {
  const { identity } = await devices.getDevices({ deviceKey: key.publicKey });
  if (!identity) throw new Error("no identity");
  return new CheckedIdentity(identity);
}

export interface Person extends Api {
  id: string;
  account: GoogleAccount;
  key: DeviceKey;
}

// With their first device linked.
export const person = async (name: string): Promise<Person> => {
  const { account, cookie } = await signIn(name);
  const api = apiFor(cookie);
  const id = (await api.users.getMe({})).user?.id ?? "";
  const key = await newDeviceKey();
  await startOn(api, key);
  return { ...api, id, account, key };
};

// The same person, on a device that isn't linked yet.
export async function anotherDevice({ id, account }: Person): Promise<Person> {
  const { cookie } = await signIn(account.name, account);
  return { ...apiFor(cookie), id, account, key: await newDeviceKey() };
}

export async function pairedHousehold(owner: Api) {
  const computer = await connectedComputer();
  const code = await computer.pairingCode();
  const { household } = await owner.households.createHousehold(newHousehold(code));
  await computer.next("assignment");
  return { householdId: household?.id ?? "", computer };
}

export async function invite(owner: Api, householdId: string) {
  const secret = newInviteSecret();
  await owner.households.createInvite({ householdId, key: inviteKeyOf(secret) });
  return secret;
}

export async function askToJoin(who: Person, secret: string) {
  const signature = signJoining(secret, await identityOf(who));
  return who.households.askToJoin({ inviteKey: inviteKeyOf(secret), signature });
}

// As an owner's app does, with the request that it showed.
export async function admit(
  owner: Api,
  { householdId, userId, role }: { householdId: string; userId: string; role: Role },
) {
  const { joinRequests } = await owner.households.getHousehold({ householdId });
  const request = joinRequests.find(({ user }) => user?.id === userId);
  const signature = request?.signature ?? new Uint8Array();
  return owner.households.admitMember({ householdId, userId, role, signature });
}

export async function admitted(
  owner: Api,
  { householdId, computer }: { householdId: string; computer: HomeComputer },
  name: string,
  role = Role.EDITOR,
) {
  const member = await person(name);
  await askToJoin(member, await invite(owner, householdId));
  await admit(owner, { householdId, userId: member.id, role });
  await computer.next("assignment");
  return member;
}

// What its object last kept about it. It has to be disconnected first, or that would change again.
export const hasBeenOffline = ({ id }: HomeComputer, days: number) =>
  runInDurableObject(exports.HomeServer.getByName(id), (_, { storage }) =>
    storage.kv.put("lastSeenAt", Date.now() - days * 24 * 60 * 60_000),
  );

export const savedAbout = ({ id }: HomeComputer) =>
  runInDurableObject(exports.HomeServer.getByName(id), async (_, { storage }) => ({
    keys: [...storage.kv.list()].map(([key]) => key),
    alarm: await storage.getAlarm(),
  }));

export const NOTHING = { keys: [], alarm: null };
