import { Code, ConnectError } from "@connectrpc/connect";
import { Role } from "@moneymap/contract/cloud";

export type MemberRole = "owner" | "editor" | "viewer";

export const ROLES: Record<MemberRole, Role> = {
  owner: Role.OWNER,
  editor: Role.EDITOR,
  viewer: Role.VIEWER,
};

export function readRole(role: Role): MemberRole {
  const found = (Object.keys(ROLES) as MemberRole[]).find((name) => ROLES[name] === role);
  if (!found) throw new ConnectError("unknown role", Code.InvalidArgument);
  return found;
}
