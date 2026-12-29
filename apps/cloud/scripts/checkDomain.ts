import { DEPLOYMENTS } from "../deployments.ts";

// Checks that the token in CLOUDFLARE_API_TOKEN can attach production's domain to its Worker, without changing anything.
// The deploy puts the new version online first, so without that permission people could no longer sign in.

const API = "https://api.cloudflare.com/client/v4";
const HOW = "See Move to a domain in apps/cloud/README.md.";

const { hostname } = new URL(DEPLOYMENTS.production.address);

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error("CLOUDFLARE_API_TOKEN isn't set. See the README in apps/cloud.");

const get = (path: string) =>
  fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });

const found = await get(`/zones?name=${hostname}`);
if (!found.ok) throw new Error(`Cloudflare's API answered ${found.status} for the domain`);
// Only lists what the token has a permission for.
const { result } = (await found.json()) as { result: { id: string; status: string }[] };
const [zone] = result;
if (!zone) throw new Error(`The token has no permission for ${hostname}. ${HOW}`);
if (zone.status !== "active") {
  throw new Error(`Cloudflare says that ${hostname} is ${zone.status}, but it has to be active`);
}

// Cloudflare doesn't say what a token may change. Reading the routes at least needs the same permission, or its read-only
// variant.
const routes = await get(`/zones/${zone.id}/workers/routes`);
if (!routes.ok) {
  throw new Error(`The token can't use Workers on ${hostname} (${routes.status}). ${HOW}`);
}
console.log(`✓ The token can use Workers on ${hostname}`);
