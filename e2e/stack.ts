import { type ChildProcess, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startLocalDatabase } from "@moneymap/cloud/localDatabase";
import { type BrowserContext, test as base } from "@playwright/test";
import { makeSignature } from "better-auth/crypto";
import postgres from "postgres";

// Other ports than development and installed servers use, so that they can run at the same time.
const ORIGIN = "http://localhost:5175";
const SETUP = "http://127.0.0.1:47823";
const AUTH_SECRET = randomBytes(32).toString("base64url");
const STARTS_WITHIN_MS = 60_000;

const inRepository = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

interface Stack {
  // Goes on from after Google's part of signing in.
  signIn: (context: BrowserContext, name: string) => Promise<void>;
  pairingCode: () => Promise<string>;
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

async function stop(child: ChildProcess) {
  if (child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  await exited;
}

function startCloud(databaseUrl: string) {
  const tokenKey = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  const vite = inRepository("apps/cloud/node_modules/vite/bin/vite.js");
  const args = [vite, "preview", "--port", new URL(ORIGIN).port, "--strictPort"];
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

async function signIn(sql: postgres.Sql, context: BrowserContext, name: string) {
  const [user, token] = [crypto.randomUUID(), crypto.randomUUID()];
  await sql`INSERT INTO users (id, name, email, email_verified)
    VALUES (${user}, ${name}, ${`${user}@example.com`}, true)`;
  await sql`INSERT INTO sessions (id, user_id, token, expires_at)
    VALUES (${crypto.randomUUID()}, ${user}, ${token}, now() + interval '1 day')`;
  const value = encodeURIComponent(`${token}.${await makeSignature(token, AUTH_SECRET)}`);
  await context.addCookies([
    { name: "moneymap.session_token", value, url: ORIGIN, httpOnly: true, sameSite: "Lax" },
  ]);
}

// These versions can be mixed, to test them together before they're online together:
//
//   the web app and the cloud   the ones in this folder
//   MONEYMAP_SERVER             a moneymap-server program, instead of this folder's
//   MONEYMAP_MIGRATIONS         a folder like apps/cloud/migrations, instead of this folder's
export const test = base.extend<object, { stack: Stack }>({
  baseURL: ORIGIN,
  stack: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright wants a pattern here.
    async ({}, provide) => {
      const migrations = process.env.MONEYMAP_MIGRATIONS;
      const program =
        process.env.MONEYMAP_SERVER || inRepository("apps/server/bin/moneymap-server");
      const data = await mkdtemp(join(tmpdir(), "moneymap-e2e-"));
      const cleanUps = [() => rm(data, { recursive: true })];
      try {
        const database = await startLocalDatabase({
          port: 0,
          ...(migrations && { migrations }),
        });
        cleanUps.unshift(database.stop);
        const sql = postgres(database.url, { max: 1, fetch_types: false });
        cleanUps.unshift(() => sql.end());
        const cloud = startCloud(database.url);
        cleanUps.unshift(() => stop(cloud));
        await eventually("The web app", async () => (await fetch(ORIGIN)).ok);
        const address = new URL(SETUP).host;
        const options = ["-cloud", ORIGIN, "-no-tunnel", "-addr", address, "-data", data];
        const homeServer = start(program, options, data);
        cleanUps.unshift(() => stop(homeServer));

        await provide({
          signIn: (context, name) => signIn(sql, context, name),
          pairingCode: () =>
            eventually("The pairing code", async () => {
              const setup = (await (await fetch(`${SETUP}/api/setup`)).json()) as { code?: string };
              return setup.code;
            }),
        });
      } finally {
        for (const cleanUp of cleanUps) await cleanUp();
      }
    },
    { scope: "worker", timeout: 2 * STARTS_WITHIN_MS },
  ],
});
