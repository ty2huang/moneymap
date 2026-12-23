import { Code } from "@connectrpc/connect";
import {
  type GetHouseholdResponse,
  type Member as MemberMessage,
  Role as RoleMessage,
} from "@moneymap/contract/cloud";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Member, Role } from "../data/model";
import { toast } from "../ui/toast";
import { codeOf, households, kept } from "./api";

const LOOK_EVERY_MS = 15_000;
const LOOK_EVERY_MS_IN_A_MOVE = 5000;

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

export const householdKey = (householdId: string) => ["household", householdId];

export function useHouseholdDetails(householdId: string, { isWatched = false } = {}) {
  const queries = useQueryClient();
  return useQuery({
    queryKey: householdKey(householdId),
    async queryFn({ signal }): Promise<HouseholdDetails> {
      try {
        const details = await households.getHousehold({ householdId }, { signal });
        return { ...details, people: details.members.map(toMember) };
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
      if (state.data?.household?.move) return LOOK_EVERY_MS_IN_A_MOVE;
      return isWatched && LOOK_EVERY_MS;
    },
  });
}

const PROBLEMS: Partial<Record<Code, string>> = {
  [Code.FailedPrecondition]: "A household needs an owner. Make someone else an owner first.",
  [Code.PermissionDenied]: "Only owners can do that.",
  [Code.NotFound]: "That person isn’t there any more.",
};

interface Change {
  save: () => Promise<unknown>;
  // Said once it's saved.
  done?: ReactNode;
  // Said instead of the usual reasons for these errors.
  problems?: Partial<Record<Code, string>>;
}

export function useHouseholdChange(householdId: string) {
  const queries = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: ({ save }: Change) => save(),
    onSuccess: (_, { done }) => {
      if (done) toast(done);
    },
    onError: (error, { problems }) =>
      toast(
        problems?.[codeOf(error)] ??
          PROBLEMS[codeOf(error)] ??
          "That couldn’t be saved. Check your connection and try again.",
        "error",
      ),
    onSettled: () =>
      Promise.all([
        queries.invalidateQueries({ queryKey: householdKey(householdId) }),
        queries.invalidateQueries({ queryKey: ["me"] }),
      ]),
  });
  return { change: mutate, isSaving: isPending };
}
