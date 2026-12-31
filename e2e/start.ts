import { type ChildProcess, spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startLocalDatabase } from "@moneymap/cloud/localDatabase";
import { makeSignature } from "better-auth/crypto";
import postgres from "postgres";
import { startFrontDoor } from "./frontDoor.ts";

// Other ports than development and installed servers use, so that they can run at the same time.
export const ORIGIN = "http://localhost:5175";
const CLOUD_PORT = 5176;
export const SETUP = "http://127.0.0.1:47823";
const NEW_SETUP = "http://127.0.0.1:47824";
const AUTH_SECRET = randomBytes(32).toString("base64url");
export const STARTS_WITHIN_MS = 60_000;
const STOPS_WITHIN_MS = 10_000;

const inRepository = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

interface NewComputer {
  pairingCode: () => Promise<string>;
  // Shown once a household moves to it, for an owner to approve that.
  moveCode: () => Promise<string>;
}

export interface Stack {
  // Goes on from after Google's part of signing in, each time as if on another device. Gives back the value of the session's
  // cookie.
  signIn: (name: string) => Promise<string>;
  pairingCode: () => Promise<string>;
  // Shown on the home computer to let an owner back in.
  recoveryCode: () => Promise<string>;
  // Cuts off the home server, as if its computer lost power. It listens on another port once it's back.
  stopServer: () => Promise<void>;
  startServer: () => void;
  // Another home server, for a household to move to.
  startNewComputer: () => Promise<NewComputer>;
}

async function eventually<T>(what: string, attempt: () => Promise<T | undefined>): Promise<T> {
  const end = Date.now() + STARTS_WITHIN_MS;
  while (Date.now() < end) {
    const result = await attempt().catch(() => undefined);
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${what} took too long`);
}

function start(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  return spawn(command, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
}

// What the program says after the label, on a line of its own.
async function readLine(child: ChildProcess, label: string): Promise<string> {
  let said = "";
  for await (const chunk of child.stdout ?? []) {
    said += chunk;
    const found = new RegExp(`^${label}: (.+)$`, "m").exec(said)?.[1];
    if (found) return found;
  }
  throw new Error(`The program ended without saying its ${label}`);
}

// What the server's own page shows.
const codeAt = (setup: string, field: "code" | "moveCode") => () =>
  eventually(`The ${field}`, async () => {
    const shown: { code?: string; moveCode?: string } = await (
      await fetch(`${setup}/api/setup`)
    ).json();
    return shown[field];
  });

async function stop(child: ChildProcess, signal?: NodeJS.Signals) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill(signal);
  const force = setTimeout(() => child.kill("SIGKILL"), STOPS_WITHIN_MS);
  await exited;
  clearTimeout(force);
}

function startCloud(databaseUrl: string) {
  const tokenKey = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  const vite = inRepository("apps/cloud/node_modules/vite/bin/vite.js");
  const args = [vite, "preview", "--port", String(CLOUD_PORT), "--strictPort"];
  return start(process.execPath, args, inRepository("apps/cloud"), {
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
    APP_ORIGIN: ORIGIN,
    AUTH_SECRET,
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_CLIENT_SECRET: "test-secret",
    ACCESS_TOKEN_KEYS: JSON.stringify([tokenKey]),
    TUNNELS: "off",
  });
}

async function userNamed(sql: postgres.Sql, name: string) {
  const email = `${name.toLowerCase().replaceAll(" ", ".")}@example.com`;
  await sql`INSERT INTO users (id, name, email, email_verified)
    VALUES (${crypto.randomUUID()}, ${name}, ${email}, true) ON CONFLICT DO NOTHING`;
  const [user] = await sql<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
  if (!user) throw new Error("The user wasn't added");
  return user.id;
}

async function addSession(sql: postgres.Sql, userId: string) {
  const token = crypto.randomUUID();
  await sql`INSERT INTO sessions (id, user_id, token, expires_at)
    VALUES (${crypto.randomUUID()}, ${userId}, ${token}, now() + interval '1 day')`;
  return token;
}

// What apps/cloud/src/phoneSignIn.ts keeps once Google sends someone back.
async function addWaitingApp(
  sql: postgres.Sql,
  { code, challenge, userId }: { code: string; challenge: string; userId: string },
) {
  const identifier = `phone-sign-in:${createHash("sha256").update(code).digest("base64url")}`;
  await sql`INSERT INTO verifications (id, identifier, value, expires_at)
    VALUES (${crypto.randomUUID()}, ${identifier}, ${JSON.stringify({ challenge, userId })},
      now() + interval '1 minute')`;
}

// These versions can be mixed, to test them together before they're online together:
//
//   the web app and the cloud   the ones in this folder
//   MONEYMAP_SERVER             a moneymap-server program, instead of this folder's
//   MONEYMAP_MIGRATIONS         a folder like apps/cloud/migrations, instead of this folder's
export async function startStack(): Promise<Stack & { stop: () => Promise<void> }> {
  const migrations = process.env.MONEYMAP_MIGRATIONS;
  const program = process.env.MONEYMAP_SERVER || inRepository("apps/server/bin/moneymap-server");
  const data = await mkdtemp(join(tmpdir(), "moneymap-e2e-"));
  const cleanUps: (() => unknown)[] = [() => rm(data, { recursive: true })];
  const stopAll = async () => {
    for (const cleanUp of cleanUps.splice(0)) await cleanUp();
  };
  try {
    const database = await startLocalDatabase({ port: 0, ...(migrations && { migrations }) });
    cleanUps.unshift(database.stop);
    const sql = postgres(database.url, { max: 1, fetch_types: false });
    cleanUps.unshift(() => sql.end());
    const cloud = startCloud(database.url);
    cleanUps.unshift(() => stop(cloud));
    const frontDoor = await startFrontDoor({
      port: Number(new URL(ORIGIN).port),
      cloudPort: CLOUD_PORT,
      people: () => sql<{ id: string; name: string }[]>`SELECT id, name FROM users ORDER BY name`,
      async codeFor(userId, challenge) {
        const code = randomBytes(32).toString("base64url");
        await addWaitingApp(sql, { code, challenge, userId });
        return code;
      },
    });
    cleanUps.unshift(frontDoor.stop);
    await eventually("The web app", async () => (await fetch(ORIGIN)).ok);
    // Without "run", which servers up to 0.3.0 don't know.
    const startAt = (setup: string, folder: string) => {
      const options = ["-cloud", ORIGIN, "-no-tunnel", "-addr", new URL(setup).host];
      return start(program, [...options, "-data", folder], folder);
    };
    const startServer = () => startAt(SETUP, data);
    let homeServer = startServer();
    cleanUps.unshift(() => stop(homeServer));

    return {
      stop: stopAll,
      stopServer: () => stop(homeServer, "SIGKILL"),
      startServer() {
        homeServer = startServer();
      },
      async signIn(name) {
        const token = await addSession(sql, await userNamed(sql, name));
        return encodeURIComponent(`${token}.${await makeSignature(token, AUTH_SECRET)}`);
      },
      async startNewComputer() {
        const folder = await mkdtemp(join(tmpdir(), "moneymap-e2e-new-"));
        cleanUps.unshift(() => rm(folder, { recursive: true }));
        const newServer = startAt(NEW_SETUP, folder);
        cleanUps.unshift(() => stop(newServer));
        return { pairingCode: codeAt(NEW_SETUP, "code"), moveCode: codeAt(NEW_SETUP, "moveCode") };
      },
      pairingCode: codeAt(SETUP, "code"),
      async recoveryCode() {
        const recovering = spawn(program, ["recover", "-data", data], {
          stdio: ["ignore", "pipe", "inherit"],
        });
        cleanUps.unshift(() => stop(recovering));
        return readLine(recovering, "Code");
      },
    };
  } catch (error) {
    await stopAll();
    throw error;
  }
}
