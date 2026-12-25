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
