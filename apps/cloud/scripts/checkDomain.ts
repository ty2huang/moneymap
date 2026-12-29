import { DEPLOYMENTS } from "../deployments.ts";

// Checks that the token in CLOUDFLARE_API_TOKEN can attach production's domain to its Worker, without changing anything.
// The deploy puts the new version online first, so without that permission people could no longer sign in.

const { address, zone } = DEPLOYMENTS.production;
const { hostname } = new URL(address);
const HOW = "See Move to a domain in apps/cloud/README.md.";

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error("CLOUDFLARE_API_TOKEN isn't set. See the README in apps/cloud.");

const get = (path: string) =>
  fetch(`https://api.cloudflare.com/client/v4/zones/${zone}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

// Cloudflare doesn't say what a token may change. Reading the routes at least needs the same permission, or its read-only
// variant.
const routes = await get("/workers/routes");
if (!routes.ok) {
  throw new Error(`The token can't use Workers on ${hostname} (${routes.status}). ${HOW}`);
}
const details = await get("");
if (!details.ok) throw new Error(`Cloudflare's API answered ${details.status} for ${hostname}`);
const { result } = (await details.json()) as { result: { name: string; status: string } };
if (hostname !== result.name && !hostname.endsWith(`.${result.name}`)) {
  throw new Error(`The zone in deployments.ts is ${result.name}, not the one of ${hostname}`);
}
if (result.status !== "active") {
  throw new Error(`Cloudflare says that ${result.name} is ${result.status}, but it has to be active`);
}
console.log(`✓ The token can use Workers on ${hostname}`);
