import { Role } from "@moneymap/contract/cloud";

export type MemberRole = "owner" | "editor" | "viewer";

export const ROLES: Record<MemberRole, Role> = {
  owner: Role.OWNER,
  editor: Role.EDITOR,
  viewer: Role.VIEWER,
};
