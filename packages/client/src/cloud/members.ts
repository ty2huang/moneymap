import {
  type GetHouseholdResponse,
  type Member as MemberMessage,
  Role as RoleMessage,
} from "@moneymap/contract/cloud";
import type { Member, Role } from "../data/model";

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

export const withPeople = (details: GetHouseholdResponse): HouseholdDetails => ({
  ...details,
  people: details.members.map(toMember),
});

// How many there are besides this person, and how many of them the household's computer lets in. An owner has to stay if
// that's none, because nobody could let the others back in.
export function otherOwners({ members }: HouseholdDetails, userId: string) {
  const others = members.filter(
    ({ user, role, leftAt }) => user?.id !== userId && roleOf(role) === "owner" && !leftAt,
  );
  return { all: others.length, letIn: others.filter(({ needsInvite }) => !needsInvite).length };
}

// Why someone can't leave the household. Null if they can.
export function whyStay(details: HouseholdDetails, userId: string): string | null {
  const members = details.people.filter(({ hasLeft }) => !hasLeft);
  if (members.length === 1) return "You’re the only member. Delete the household instead.";
  const isOwner = members.some((one) => one.userId === userId && one.role === "owner");
  const others = otherOwners(details, userId);
  if (!isOwner || others.letIn) return null;
  return others.all
    ? "The other owners can’t get in now. Let one of them back in first."
    : "You’re the only owner. Make someone else an owner first.";
}
