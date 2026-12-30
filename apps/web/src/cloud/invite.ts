import { inviteLink, inviteSecretIn } from "@moneymap/client/identity/invite";

const KEPT = "moneymap.invite";

export const linkWith = (secret: string) => inviteLink(window.location.origin, secret);

// The secret from the invite link that someone opened. Empty if the link got cut off or is from before invites had one,
// and null if this isn't an invite link.
export function openedInvite(): string | null {
  const { pathname, hash } = window.location;
  if (!/^\/app\/join(\/|$)/.test(pathname)) return null;
  const secret = inviteSecretIn(hash.slice(1));
  // Google sends the person back to the address without the part after "#", because that isn't for the cloud.
  if (secret) sessionStorage.setItem(KEPT, secret);
  else if (hash) forgetInvite();
  return sessionStorage.getItem(KEPT) ?? "";
}

// Someone can paste the address of another opened invite in this tab. If only the part after "#" differs, the browser
// doesn't load the page again.
export const watchForInvites = () =>
  window.addEventListener("hashchange", () => {
    if (openedInvite() !== null) window.location.reload();
  });

export const forgetInvite = () => sessionStorage.removeItem(KEPT);
