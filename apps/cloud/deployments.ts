// The ids aren't secret. Only this Cloudflare account can use them.
export const DEPLOYMENTS = {
  production: {
    worker: "moneymap",
    // The Worker's own domain. Staging has none, so scripts/findAddress.ts looks up its workers.dev address.
    address: "https://usemoneymap.ca",
    // Cloudflare's id for the domain, which is on its overview page.
    zone: "456d2df2a391f0239dd642aa393f2126",
    hyperdrive: "c81efd90501342adb44dc92abd60e636",
    // Workers of one account that use the same numbers would count towards each other's limits.
    rateLimits: { pairing: "1", connections: "2", devices: "3" },
  },
  staging: {
    worker: "moneymap-staging",
    hyperdrive: "289df1a71e6541a6ac291b059065de15",
    rateLimits: { pairing: "4", connections: "5", devices: "6" },
  },
} as const;

export type DeploymentName = keyof typeof DEPLOYMENTS;

export const isDeployment = (name: string | undefined): name is DeploymentName =>
  name !== undefined && Object.hasOwn(DEPLOYMENTS, name);
