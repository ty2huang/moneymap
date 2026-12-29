import { openedInvite } from "./invite";

// The same page at the app's own address, if it was opened at another one that also leads to the app. People can't sign in
// there. An invite's secret goes along, because a page only has it in its address until Google signs the person in.
export function pageAtOwnAddress(
  opened: string,
  invite: string | null,
  own: string | undefined = import.meta.env.VITE_ADDRESS,
): string | undefined {
  const { origin } = new URL(opened);
  if (!own || origin === own) return undefined;
  const page = new URL(own + opened.slice(origin.length));
  if (invite) page.hash = invite;
  return page.href;
}

// Returns whether the page leaves.
export function goToOwnAddress(): boolean {
  const page = pageAtOwnAddress(window.location.href, openedInvite());
  if (page) window.location.replace(page);
  return !!page;
}
