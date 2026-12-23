export interface AssignedTunnel {
  token: string;
  hostname: string;
}

export interface TunnelSettings {
  // Each household gets a name under it, so it has to be a zone in the account.
  domain: string;
  accountId: string;
  zoneId: string;
  // Needs Account > Cloudflare Tunnel > Edit, and Zone > DNS > Edit.
  apiToken: string;
}

// TUNNELS is "off" while there's no domain, or a JSON TunnelSettings. When it's off, servers make temporary tunnels
// themselves, and leave the permanent ones they were given the next time they connect.
export function tunnelSettings(env: Env): TunnelSettings | null {
  return env.TUNNELS === "off" ? null : (JSON.parse(env.TUNNELS) as TunnelSettings);
}

export const isUnder = (hostname: string, { domain }: TunnelSettings) =>
  hostname.endsWith(`.${domain}`);

function connectApi({ accountId, zoneId, apiToken }: TunnelSettings) {
  return {
    async call<T>(method: string, path: string, body?: unknown): Promise<T> {
      const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
        method,
        headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const answer = (await response.json()) as { success: boolean; errors: unknown; result: T };
      if (!answer.success) {
        const [where] = path.split("?");
        throw new Error(`${method} ${where} failed: ${JSON.stringify(answer.errors)}`);
      }
      return answer.result;
    },
    tunnels: `/accounts/${accountId}/cfd_tunnel`,
    records: `/zones/${zoneId}/dns_records`,
  };
}

const nameOf = (householdId: string) => `moneymap-${householdId}`;
const hostnameOf = (householdId: string, { domain }: TunnelSettings) =>
  `home-${householdId}.${domain}`;

// Both are safe to call again if an earlier try stopped halfway.

export async function assignTunnel(
  settings: TunnelSettings,
  householdId: string,
): Promise<AssignedTunnel> {
  const { call, tunnels, records } = connectApi(settings);
  const name = nameOf(householdId);
  const [existing] = await call<{ id: string }[]>(
    "GET",
    `${tunnels}?name=${name}&is_deleted=false`,
  );
  // "local" leaves it to the home server to say which port the tunnel leads to.
  const { id } =
    existing ?? (await call<{ id: string }>("POST", tunnels, { name, config_src: "local" }));

  const hostname = hostnameOf(householdId, settings);
  const record = {
    type: "CNAME",
    name: hostname,
    content: `${id}.cfargotunnel.com`,
    proxied: true,
  };
  const [old] = await call<{ id: string }[]>("GET", `${records}?name=${hostname}`);
  if (old) await call("PUT", `${records}/${old.id}`, record);
  else await call("POST", records, record);

  return { hostname, token: await call<string>("GET", `${tunnels}/${id}/token`) };
}

export async function removeTunnel(settings: TunnelSettings, householdId: string): Promise<void> {
  const { call, tunnels, records } = connectApi(settings);
  const hostname = hostnameOf(householdId, settings);
  for (const { id } of await call<{ id: string }[]>("GET", `${records}?name=${hostname}`)) {
    await call("DELETE", `${records}/${id}`);
  }
  const found = await call<{ id: string }[]>(
    "GET",
    `${tunnels}?name=${nameOf(householdId)}&is_deleted=false`,
  );
  // cascade also closes the connections that the home computer still has open.
  for (const { id } of found) await call("DELETE", `${tunnels}/${id}?cascade=true`);
}
