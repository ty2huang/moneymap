import { Code } from "@connectrpc/connect";
import {
  type GetHouseholdResponse,
  type Member as MemberMessage,
  Role as RoleMessage,
  ServerState,
} from "@moneymap/contract/cloud";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Member, Role } from "../data/model";
import { toast } from "../ui/toast";
import { codeOf, households, kept } from "./api";
import { needsUpdate } from "./serverStates";

const LOOK_EVERY_MS = 15_000;
const LOOK_EVERY_MS_IN_A_MOVE = 5000;
const LOOK_EVERY_MS_IN_AN_UPDATE = 3000;

export const roleOf = (role: RoleMessage): Role =>
  role === RoleMessage.OWNER ? "owner" : role === RoleMessage.EDITOR ? "editor" : "viewer";
export const ROLE_MESSAGES: Record<Role, RoleMessage> = {
  owner: RoleMessage.OWNER,
  editor: RoleMessage.EDITOR,
  viewer: RoleMessage.VIEWER,
};

const toMember = ({ user, role, leftAt }: MemberMessage): Member => ({
  userId: user?.id ?? "",
  name: user?.name ?? "",
  role: roleOf(role),
  hasLeft: Boolean(leftAt),
});

export interface HouseholdDetails extends GetHouseholdResponse {
  // Includes people who left, because old records name them.
  people: Member[];
}

const withPeople = (details: GetHouseholdResponse): HouseholdDetails => ({
  ...details,
  people: details.members.map(toMember),
});

export const ownersIn = ({ people }: HouseholdDetails) =>
  people.filter(({ role, hasLeft }) => role === "owner" && !hasLeft).length;

export const householdKey = (householdId: string) => ["household", householdId];

export function useHouseholdDetails(householdId: string, { isWatched = false } = {}) {
  const queries = useQueryClient();
  const expected = useMutationState({
    filters: { mutationKey: householdKey(householdId), status: "pending" },
    select: ({ state }) => (state.variables as Change).expect,
  });
  const { data: saved, failureCount } = useQuery({
    queryKey: householdKey(householdId),
    async queryFn({ signal }): Promise<HouseholdDetails> {
      try {
        const before = queries.getQueryData<HouseholdDetails>(householdKey(householdId));
        const now = withPeople(await households.getHousehold({ householdId }, { signal }));
        if (before) sayIfUpdated(before, now);
        return now;
      } catch (error) {
        // Signed out or removed since the app opened, so it has to look again at who's here.
        if ([Code.Unauthenticated, Code.NotFound].includes(codeOf(error))) {
          void queries.invalidateQueries({ queryKey: ["me"] });
        }
        throw error;
      }
    },
    ...kept,
    refetchInterval({ state }) {
      const { move, server } = state.data?.household ?? {};
      if (server?.state === ServerState.UPDATING) return LOOK_EVERY_MS_IN_AN_UPDATE;
      if (move) return LOOK_EVERY_MS_IN_A_MOVE;
      return (isWatched || (server && needsUpdate(server))) && LOOK_EVERY_MS;
    },
  });
  // Shown on top rather than put in the cache, so that a change that fails leaves nothing behind.
  const data =
    saved && expected.reduce((now, expect) => (expect ? withPeople(expect(now)) : now), saved);
  return { data, failureCount };
}

const RESTARTING = 2;

function sayIfUpdated(
  { household: before }: HouseholdDetails,
  { household: now }: HouseholdDetails,
) {
  const last = before?.server;
  if (last?.state !== ServerState.UPDATING || now?.server?.state !== ServerState.ONLINE) return;
  // It can already have the new version while it's restarting. If it stays online after that, the update worked.
  if (last.updateStep !== RESTARTING && last.version === now.server.version) return;
  toast(`Updated ${now.name}’s server to ${now.server.version}`);
}

const PROBLEMS: Partial<Record<Code, string>> = {
  [Code.FailedPrecondition]: "A household needs an owner. Make someone else an owner first.",
  [Code.PermissionDenied]: "Only owners can do that.",
  [Code.NotFound]: "That person isn’t there any more.",
};

interface Change {
  save: () => Promise<unknown>;
  // What it changes, to show that while it's being saved.
  expect?: (now: HouseholdDetails) => GetHouseholdResponse;
  // Said once it's saved.
  done?: ReactNode;
  // Said instead of the usual reasons for these errors.
  problems?: Partial<Record<Code, string>>;
}

export function useHouseholdChange(householdId: string) {
  const queries = useQueryClient();
  const queryKey = householdKey(householdId);
  const lookAgain = () => {
    void queries.invalidateQueries({ queryKey: ["me"] });
    return queries.invalidateQueries({ queryKey });
  };
  const { mutate, isPending } = useMutation({
    mutationKey: queryKey,
    // One at a time, because the last of two changes to a role has to win.
    scope: { id: queryKey.join(" ") },
    mutationFn: ({ save }: Change) => save(),
    onSuccess(_, { done }) {
      if (done) toast(done);
      return lookAgain();
    },
    onError(error, { problems }) {
      toast(
        problems?.[codeOf(error)] ??
          PROBLEMS[codeOf(error)] ??
          "That couldn’t be saved. Check your connection and try again.",
        "error",
      );
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void lookAgain();
    },
  });
  return { change: mutate, isSaving: isPending };
}
