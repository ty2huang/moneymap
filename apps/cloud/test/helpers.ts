import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { create, fromBinary, type MessageInitShape, toBinary } from "@bufbuild/protobuf";
import { type Client, Code, ConnectError, createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  AccessTokenService,
  FromServerSchema,
  HouseholdService,
  Role,
  type ToServer,
  ToServerSchema,
  UserService,
} from "@moneymap/contract/cloud";
import { UnsecuredJWT } from "jose";
import postgres from "postgres";
import { vi } from "vitest";

const ORIGIN = env.APP_ORIGIN;

export async function query(text: string, values: string[]) {
  const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, fetch_types: false });
  return await sql.unsafe(text, values);
}

export const callWorker = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }));

// Goes through the real sign-in, except that Google's answer is made up.
export async function signIn(name: string) {
  const start = await callWorker("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ provider: "google", callbackURL: "/" }),
  });
  const { url } = (await start.json()) as { url: string };
  const google = new URL(url);
  const { email, back } = await comeBackFromGoogle(name, google, cookiesOf(start));
  return { email, cookie: cookiesOf(back), google, landedOn: back };
}

export async function comeBackFromGoogle(name: string, google: URL, cookie: string) {
  const email = `${name.toLowerCase().replace(" ", ".")}.${crypto.randomUUID()}@example.com`;
  const idToken = new UnsecuredJWT({ name, email, email_verified: true })
    .setSubject(crypto.randomUUID())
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
  timeZone: "America/Toronto",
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

export const person = async (name: string) => {
  const api = apiFor((await signIn(name)).cookie);
  const id = (await api.users.getMe({})).user?.id ?? "";
  return { ...api, id };
};

export async function pairedHousehold(owner: Api) {
  const computer = await connectedComputer();
  const code = await computer.pairingCode();
  const { household } = await owner.households.createHousehold(newHousehold(code));
  await computer.next("assignment");
  return { householdId: household?.id ?? "", computer };
}

export async function admitted(owner: Api, householdId: string, name: string, role = Role.EDITOR) {
  const member = await person(name);
  const { inviteCode } = await owner.households.regenerateInviteCode({ householdId });
  await member.households.askToJoin({ inviteCode });
  await owner.households.admitMember({ householdId, userId: member.id, role });
  return { member, inviteCode };
}

export const savedAbout = ({ id }: HomeComputer) =>
  runInDurableObject(exports.HomeServer.getByName(id), async (_, { storage }) => ({
    keys: [...storage.kv.list()].map(([key]) => key),
    alarm: await storage.getAlarm(),
  }));

export const NOTHING = { keys: [], alarm: null };
