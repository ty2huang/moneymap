const INVITE_PATH = /\/join\/([^/?#\s]+)/;
const LENGTH = 8;

export const inviteLink = (code: string) => `${window.location.origin}/join/${code}`;

const readCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");

// From a link or the code itself. Null if it can't be either.
export function inviteCodeIn(text: string): string | null {
  const code = readCode(INVITE_PATH.exec(text)?.[1] ?? text);
  return code.length === LENGTH ? code : null;
}

// Set when someone opened an invite link, even one that got cut off.
export function openedInvite(): string | null {
  const typed = INVITE_PATH.exec(window.location.pathname)?.[1];
  return typed === undefined ? null : readCode(typed);
}

// Such as "ABCD-2345", which is easier to read out.
export const spacedCode = (code: string) =>
  `${code.slice(0, LENGTH / 2)}-${code.slice(LENGTH / 2)}`;
