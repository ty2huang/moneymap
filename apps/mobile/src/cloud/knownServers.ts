import type { KnownServers } from "@moneymap/client/cloud/access";
import { secrets } from "../device/secrets";
import { toast } from "../ui/toast";

const keyOf = (householdId: string) => `server.${householdId}`;

export const tellNoKeychain = () =>
  toast("This phone couldn’t check your household’s computer. Restart it, then try again.", "bad");

// Without this it would only look as if the server can't be reached. Each says so once, because the app keeps trying.
function sayingSo<A extends unknown[], T>(use: (...args: A) => T) {
  let hasSaid = false;
  return (...args: A): T => {
    try {
      const result = use(...args);
      hasSaid = false;
      return result;
    } catch (error) {
      if (!hasSaid) tellNoKeychain();
      hasSaid = true;
      throw error;
    }
  };
}

export const knownServers: KnownServers = {
  get: sayingSo((householdId) => secrets.get(keyOf(householdId))),
  set: sayingSo((householdId, server) => secrets.set(keyOf(householdId), server)),
};
