import type { Role } from "../data/model";

export const ROLES: Record<Role, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export const ABILITIES: Record<Role, string> = {
  owner:
    "Everything an editor can do, plus manage members, roles, invite links and household settings.",
  editor: "Add and edit accounts, assets, categories, transactions, transfers and investments.",
  viewer: "Sees everything, changes nothing. Good for an accountant or advisor.",
};

// Such as "an Editor".
export const aRole = (role: Role) => `${role === "viewer" ? "a" : "an"} ${ROLES[role]}`;
