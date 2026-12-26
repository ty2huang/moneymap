import { create } from "@bufbuild/protobuf";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { isServerOnline, needsUpdate } from "@moneymap/client/cloud/serverStates";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { inviteKeyOf, newInviteSecret } from "@moneymap/client/identity/invite";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type JoinRequest, ServerState } from "@moneymap/contract/cloud";
import * as pb from "@moneymap/contract/home";
import { useMutation } from "@tanstack/react-query";
import { use, useSyncExternalStore } from "react";
import { HouseholdContext } from "../app/household";
import { toast } from "../ui/toast";
import { households } from "./api";
import { SaidError } from "./householdDetails";
import { linkWith } from "./invite";

// The household's computer checks each invite itself, so these need it and not only the cloud.

export interface Invite {
  key: Uint8Array;
  link: string;
  // Such as "Dec 28".
  lastDay: string;
}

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
  if (server.state === ServerState.UPDATING || (isServerOnline(server) && needsUpdate(server)))
    return "once the household’s computer is updated";
  if (!isServerOnline(server)) return "once the household’s computer is online";
  return isOpen
    ? "once this page can reach the household’s computer"
    : "after you go back and open the household";
}

async function make(householdId: string, client: HouseholdClient): Promise<Invite> {
  const secret = newInviteSecret();
  const key = inviteKeyOf(secret);
  const value = create(pb.CreateInviteRequestSchema, { key });
  const answer = await client.ask({ case: "createInvite", value });
  if (answer.case !== "done") throw new Error(`The server answered with ${answer.case}`);
  const { expiresAt } = await households.createInvite({ householdId, key });
  const lastDay = expiresAt ? todayISO(timestampDate(expiresAt)) : todayISO();
  return {
    key,
    link: linkWith(secret),
    lastDay: fmtDate(lastDay, { month: "short", day: "numeric" }),
  };
}

export function useNewInvite(householdId: string, onMade: (invite: Invite) => void) {
  const client = useConnectedClient();
  const { mutate, isPending } = useMutation({
    async mutationFn() {
      if (!client) throw new Error("The household's computer can't be reached");
      return make(householdId, client);
    },
    onSuccess: onMade,
    onError: () =>
      toast("The link couldn’t be created. Check your connection and try again.", "error"),
  });
  return { create: () => mutate(), isCreating: isPending };
}

// Has the household's computer remember who this is, from the invite and not from what the cloud says.
export async function letIn(
  client: HouseholdClient,
  { user, identity, inviteKey, signature, askedAt }: JoinRequest,
) {
  if (!user || !identity || !askedAt) throw new Error("The request isn't complete");
  const value = create(pb.AdmitPersonRequestSchema, {
    userId: user.id,
    identity,
    inviteKey,
    signature,
    askedAt,
  });
  const answer = await client.ask({ case: "admitPerson", value });
  const { NOT_FOUND, INVALID } = pb.Error_Code;
  if (answer.case === "error" && [NOT_FOUND, INVALID].includes(answer.value.code)) {
    throw new SaidError("This link can’t be used any more. Decline it, and send a new one.");
  }
  if (answer.case !== "done") throw new Error(`The server answered with ${answer.case}`);
}
