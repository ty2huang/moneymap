import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { DEPLOYMENTS } from "../deployments.ts";

// Checks that the version online is the one that was just built, and that it can sign people in. Before a release, with
// --address-only, it checks that the address leads to the version that's still online, and that people can sign in there.

const TRY_FOR_MS = 120_000;
const TRY_EVERY_MS = 5_000;
const ANSWER_WITHIN_MS = 10_000;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { "address-only": { type: "boolean" } },
});
const [address] = positionals;
if (!address) {
  throw new Error("Usage: node scripts/checkLive.ts [--address-only] <address or production>");
}
const { origin } = new URL(address === "production" ? DEPLOYMENTS.production.address : address);

function expect(isTrue: unknown, problem: string): asserts isTrue {
  if (!isTrue) throw new Error(problem);
}

const request = (path: string, init?: RequestInit) =>
  fetch(new URL(path, origin), { ...init, signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });

const post = (path: string, body: unknown) =>
  request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });

async function servesPage(folder: string) {
  const file = new URL(`../../web/dist${folder}index.html`, import.meta.url);
  const built = await readFile(file, "utf8");
  const page = await request(folder);
  expect(page.ok, `the page answered ${page.status}`);
  expect((await page.text()) === built, "the page is from another build");
  expect(page.headers.has("Content-Security-Policy"), "the security headers are missing");

  const script = built.match(/<script[^>]* src="([^"]+)"/)?.[1];
  expect(script, "the page has no script");
  const code = await request(script);
  // A missing file would also answer 200, with the page.
  const isScript = code.headers.get("Content-Type")?.includes("javascript");
  expect(code.ok && isScript, "the page's script is missing");
}

const servesTheLandingPage = () => servesPage("/");
const servesTheApp = () => servesPage("/app/");

async function followsRedirects() {
  const [app, inside, ...old] = await Promise.all([
    request("/app/").then((page) => page.text()),
    request("/app/transactions").then((page) => page.text()),
    request("/download", { redirect: "manual" }),
    request("/download/", { redirect: "manual" }),
  ]);
  expect(inside === app, "a page inside the app isn't the app");
  for (const { status, headers } of old) {
    const leadsTo = headers.get("Location");
    expect(
      status === 302 && leadsTo === "/#downloads",
      `/download leads to ${leadsTo} (${status})`,
    );
  }
}

async function keepsStrangersOut() {
  const { status } = await post("/api/moneymap.cloud.v1.UserService/GetMe", {});
  expect(status === 401, `GetMe answered ${status} to someone who isn't signed in`);
}

// Needs the database, and the secrets for the address and the Google client.
async function startsSignIn() {
  const response = await post("/api/auth/sign-in/social", {
    provider: "google",
    callbackURL: "/app/",
  });
  expect(response.ok, `starting to sign in answered ${response.status}`);
  const google = new URL(((await response.json()) as { url: string }).url);
  expect(google.hostname === "accounts.google.com", "signing in doesn't go to Google");
  expect(google.searchParams.get("client_id"), "the Google client is missing");
  const back = google.searchParams.get("redirect_uri");
  expect(back === `${origin}/api/auth/callback/google`, "Google would send people elsewhere");
}

// A new version takes a moment to reach all of Cloudflare.
async function eventually(check: () => Promise<void>) {
  const end = Date.now() + TRY_FOR_MS;
  while (true) {
    try {
      await check();
      console.log(`✓ ${check.name}`);
      return;
    } catch (error) {
      if (Date.now() > end) throw new Error(`${check.name} failed`, { cause: error });
      await sleep(TRY_EVERY_MS);
    }
  }
}

const addressChecks = [keepsStrangersOut, startsSignIn];
const checks = values["address-only"]
  ? addressChecks
  : [servesTheLandingPage, servesTheApp, followsRedirects, ...addressChecks];
for (const check of checks) await eventually(check);
