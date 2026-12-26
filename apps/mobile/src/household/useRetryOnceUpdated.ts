import { householdKey } from "@moneymap/client/cloud/household";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { isServerOnline, needsUpdate } from "@moneymap/client/cloud/serverStates";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { useState, useSyncExternalStore } from "react";
import { queries } from "../device/queries";

export function retryOnceUpdated(householdId: string, client: HouseholdClient): () => void {
  let wasTooOld = false;
  const look = () => {
    const details = queries.getQueryData<HouseholdDetails>(householdKey(householdId));
    const server = details?.household?.server;
    if (!server) return;
    if (needsUpdate(server)) wasTooOld = true;
    // Also for a refusal that only arrives now, about what the server was before.
    else if (
      wasTooOld &&
      isServerOnline(server) &&
      client.store.getState().refusal === "server-too-old"
    ) {
      wasTooOld = false;
      client.retry();
    }
  };
  look();
  const stops = [queries.getQueryCache().subscribe(look), client.store.subscribe(look)];
  return () => {
    for (const stop of stops) stop();
  };
}

// A client that was refused because of the server's version doesn't try again by itself.
export function useRetryOnceUpdated(householdId: string, client: HouseholdClient) {
  const [subscribe] = useState(() => () => retryOnceUpdated(householdId, client));
  useSyncExternalStore(subscribe, () => null);
}
