import { type Invite, makeInvite, whenInvitesWork } from "@moneymap/client/cloud/invites";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { useMutation } from "@tanstack/react-query";
import { use, useSyncExternalStore } from "react";
import { CLOUD } from "../device/build";
import { HouseholdContext } from "../household/household";
import { toast } from "../ui/toast";
import { households } from "./api";
import { untilSignedOut } from "./session";

// Null while the household's computer can't be reached.
export function useConnectedClient(): HouseholdClient | null {
  const client = use(HouseholdContext)?.client;
  const isLive = useSyncExternalStore(
    (onChange) => client?.store.subscribe(onChange) ?? (() => {}),
    () => client?.store.getState().status === "live",
  );
  return client && isLive ? client : null;
}

// When the person can invite people or let them in, for after "You can" and its like. Null if they can now.
export function useWhenInvitesWork({ household }: HouseholdDetails): string | null {
  const isConnected = useConnectedClient() !== null;
  const server = household?.server;
  if (isConnected || !server) return null;
  return whenInvitesWork(server, "once this phone can reach the household’s computer");
}

export function useNewInvite(householdId: string, onMade: (invite: Invite) => void) {
  const client = useConnectedClient();
  const { mutate, isPending } = useMutation({
    mutationFn: () => makeInvite({ households, householdId, client }, CLOUD),
    onMutate: untilSignedOut,
    onError: (_error, _nothing, isSignedIn) =>
      isSignedIn?.() &&
      toast("The link couldn’t be created. Check your connection and try again.", "bad"),
  });
  // Not called anymore once whatever shows the link is gone.
  return { create: () => mutate(undefined, { onSuccess: onMade }), isCreating: isPending };
}
