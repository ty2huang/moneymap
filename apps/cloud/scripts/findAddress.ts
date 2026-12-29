import { appendFileSync } from "node:fs";
import { DEPLOYMENTS, isDeployment } from "../deployments.ts";

// Finds where staging's or production's Worker is online. In a GitHub workflow, it also hides the account and its
// workers.dev addresses in the public logs. A Worker with a domain had its workers.dev address before, which stays online
// and is the output "former".

const API = "https://api.cloudflare.com/client/v4";

const deployment = process.argv[2];
if (!isDeployment(deployment)) {
  throw new Error("Usage: node scripts/findAddress.ts <staging or production>");
}

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error("CLOUDFLARE_API_TOKEN isn't set. See the README in apps/cloud.");

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  // The path has the account's id, so it's left out.
  if (!response.ok) throw new Error(`Cloudflare's API answered ${response.status}`);
  return ((await response.json()) as { result: T }).result;
}

const accounts = await get<{ id: string; name: string }[]>("/accounts");
const [account] = accounts;
if (!account || accounts.length > 1) {
  throw new Error(`The token has to be for one account, but it's for ${accounts.length}`);
}
const { subdomain } = await get<{ subdomain: string }>(`/accounts/${account.id}/workers/subdomain`);
const settings = DEPLOYMENTS[deployment];
const onWorkersDev = `https://${settings.worker}.${subdomain}.workers.dev`;
const [address, former] =
  "address" in settings ? [settings.address, onWorkersDev] : [onWorkersDev, ""];

const outputs = process.env.GITHUB_OUTPUT;
if (outputs) {
  for (const secret of [account.id, account.name, subdomain]) console.log(`::add-mask::${secret}`);
  appendFileSync(outputs, `account=${account.id}\naddress=${address}\nformer=${former}\n`);
} else {
  console.log(address);
}
