import { appendFileSync } from "node:fs";

// Finds where the Worker is online. In a GitHub workflow, it also hides the address and the account in the public logs.

const API = "https://api.cloudflare.com/client/v4";
const WORKER = "moneymap";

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
const address = `https://${WORKER}.${subdomain}.workers.dev`;

const outputs = process.env.GITHUB_OUTPUT;
if (outputs) {
  for (const secret of [account.id, account.name, subdomain]) console.log(`::add-mask::${secret}`);
  appendFileSync(outputs, `account=${account.id}\naddress=${address}\n`);
} else {
  console.log(address);
}
