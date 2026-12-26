import { type Invite, makeInvite, whenInvitesWork } from "@moneymap/client/cloud/invites";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { useMutation } from "@tanstack/react-query";
import { use, useSyncExternalStore } from "react";
import { HouseholdContext } from "../app/household";
import { toast } from "../ui/toast";
import { households } from "./api";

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
  const isOpen = use(HouseholdContext) !== null;
  const isConnected = useConnectedClient() !== null;
  const server = household?.server;
  if (isConnected || !server) return null;
  return whenInvitesWork(
    server,
    isOpen
      ? "once this page can reach the household’s computer"
      : "after you go back and open the household",
  );
}

export function useNewInvite(householdId: string, onMade: (invite: Invite) => void) {
  const client = useConnectedClient();
  const { mutate, isPending } = useMutation({
    mutationFn: () => makeInvite({ households, householdId, client }, window.location.origin),
    onSuccess: onMade,
    onError: () =>
      toast("The link couldn’t be created. Check your connection and try again.", "error"),
  });
  return { create: () => mutate(), isCreating: isPending };
}
