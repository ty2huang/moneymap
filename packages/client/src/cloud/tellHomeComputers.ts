import type { Household } from "@moneymap/contract/cloud";
import { showDevices } from "../data/oneOff";
import { type AccessOptions, HouseholdAccess } from "./access";
import { isServerOnline, needsUpdate } from "./serverStates";

type Options = Omit<AccessOptions, "householdId"> & { appVersion: string };

// Shows each home computer the newest list of the person's devices. The ones that can't be reached get it once the person
// opens their household.
export async function tellHomeComputers(
  households: readonly Household[],
  { appVersion, ...options }: Options,
) {
  const reachable = households.filter(
    ({ server, needsInvite }) =>
      !needsInvite && server && isServerOnline(server) && !needsUpdate(server),
  );
  await Promise.allSettled(
    reachable.map(async ({ id: householdId }) => {
      const access = new HouseholdAccess({ householdId, ...options });
      await showDevices(await access.get({ isRefused: false }), appVersion);
    }),
  );
}
