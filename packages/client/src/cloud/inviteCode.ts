const INVITE_PATH = /\/join\/([^/?#\s]+)/;
const LENGTH = 8;

const readCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");

// Null if it isn't an invite link's path. The code can be cut off.
export function inviteCodeAt(path: string): string | null {
  const typed = INVITE_PATH.exec(path)?.[1];
  return typed === undefined ? null : readCode(typed);
}

// From a link or the code itself. Null if it can't be either.
export function inviteCodeIn(text: string): string | null {
  const code = inviteCodeAt(text) ?? readCode(text);
  return code.length === LENGTH ? code : null;
}

// Such as "ABCD-2345", which is easier to read out.
export const spacedCode = (code: string) =>
  `${code.slice(0, LENGTH / 2)}-${code.slice(LENGTH / 2)}`;
