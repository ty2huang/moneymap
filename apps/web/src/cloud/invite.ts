import { inviteCodeAt } from "@moneymap/client/cloud/inviteCode";

export const inviteLink = (code: string) => `${window.location.origin}/join/${code}`;

// Set when someone opened an invite link, even one that got cut off.
export const openedInvite = () => inviteCodeAt(window.location.pathname);
