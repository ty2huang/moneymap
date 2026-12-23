// The Hyperdrive configurations' ids aren't secret. Only this Cloudflare account can use them.
export const DEPLOYMENTS = {
  production: {
    worker: "moneymap",
    hyperdrive: "c81efd90501342adb44dc92abd60e636",
    // Workers of one account that use the same numbers would count towards each other's limits.
    rateLimits: { pairing: "1", connections: "2", invites: "3" },
  },
  staging: {
    worker: "moneymap-staging",
    hyperdrive: "289df1a71e6541a6ac291b059065de15",
    rateLimits: { pairing: "4", connections: "5", invites: "6" },
  },
} as const;

export type DeploymentName = keyof typeof DEPLOYMENTS;

export const isDeployment = (name: string | undefined): name is DeploymentName =>
  name !== undefined && Object.hasOwn(DEPLOYMENTS, name);
