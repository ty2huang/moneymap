const KEY = "moneymap.wasSignedIn";

// For the landing and download pages, which show their buttons before the cloud has answered. Some browsers throw when
// storage is blocked, and it works without it.
export function wasSignedIn(): boolean {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

export function rememberSignedIn(isSignedIn: boolean) {
  try {
    localStorage.setItem(KEY, String(isSignedIn));
  } catch {}
}
