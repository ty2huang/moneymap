import type { KnownServers } from "@moneymap/client/cloud/access";
import { secrets } from "../device/secrets";

const keyOf = (householdId: string) => `server.${householdId}`;

export const knownServers: KnownServers = {
  get: (householdId) => secrets.get(keyOf(householdId)),
  set: (householdId, server) => secrets.set(keyOf(householdId), server),
};
