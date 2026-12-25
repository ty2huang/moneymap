import { finishSignIn, isInBrowser, isReturnAddress } from "../cloud/googleSignIn";

// Only signing in opens the app with an address. Others come from outside MoneyMap, and don't get to choose the page.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  // Otherwise signInWithGoogle gets it.
  if (isReturnAddress(path) && !isInBrowser()) void finishSignIn(path);
  return initial ? "/" : null;
}
