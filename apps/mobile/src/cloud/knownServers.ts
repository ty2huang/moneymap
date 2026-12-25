import type { KnownServers } from "@moneymap/client/cloud/access";
import { secrets } from "../device/secrets";
import { toast } from "../ui/toast";

const keyOf = (householdId: string) => `server.${householdId}`;

// Without this it would look as if the server can't be reached.
function orSay<T>(use: () => T): T {
  try {
    return use();
  } catch (error) {
    toast(
      "This phone couldn’t check your household’s computer. Restart it, then try again.",
      "bad",
    );
    throw error;
  }
}

export const knownServers: KnownServers = {
  get: (householdId) => orSay(() => secrets.get(keyOf(householdId))),
  set: (householdId, server) => orSay(() => secrets.set(keyOf(householdId), server)),
};
