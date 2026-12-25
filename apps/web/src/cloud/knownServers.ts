import type { KnownServers } from "@moneymap/client/cloud/access";

const storageKey = (householdId: string) => `moneymap.server.${householdId}`;

export const knownServers: KnownServers = {
  get: (householdId) => localStorage.getItem(storageKey(householdId)),
  set: (householdId, server) => localStorage.setItem(storageKey(householdId), server),
};
