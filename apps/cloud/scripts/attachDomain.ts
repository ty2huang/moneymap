import { DEPLOYMENTS } from "../deployments.ts";
import { ANSWER_WITHIN_MS, eventually } from "./eventually.ts";

// Attaches production's domain to its Worker, and waits until it can be reached there. Changes nothing if it was attached
// before. Deploying would attach it too, but only after the new version, which needs it, is online.

const { address, worker, zone } = DEPLOYMENTS.production;
const { hostname } = new URL(address);

const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
if (!token || !account) {
  throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID have to be set");
}

const domains = `https://api.cloudflare.com/client/v4/accounts/${account}/workers/domains`;
const response = await fetch(domains, {
  method: "PUT",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ hostname, service: worker, zone_id: zone }),
});
if (!response.ok) {
  const { errors } = (await response.json()) as { errors: { code: number; message: string }[] };
  const reasons = errors.map(({ code, message }) => `${message} (${code})`).join(", ");
  const how = "See Move to a domain in apps/cloud/README.md.";
  throw new Error(`Cloudflare didn't attach ${hostname}: ${reasons}. ${how}`);
}

async function leadsToCloudflare() {
  const signal = AbortSignal.timeout(ANSWER_WITHIN_MS);
  const { headers } = await fetch(address, { redirect: "manual", signal });
  // Any answer will do, because the version that's online can be broken, and this release can be the fix.
  if (!headers.has("cf-ray")) throw new Error(`${hostname} still leads somewhere else`);
}

await eventually(leadsToCloudflare);
