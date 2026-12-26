import { createStore } from "zustand/vanilla";
import { secrets } from "../device/secrets";
import { signInMark } from "../device/signInMark";

const KEY = "session";

function attempt(use: () => void): boolean {
  try {
    use();
    return true;
  } catch (error) {
    console.error("Couldn't remove the session", error);
    return false;
  }
}

function kept(): string | null {
  try {
    const token = secrets.get(KEY);
    if (!token || signInMark.isFor(token)) return token;
  } catch (error) {
    console.error("Couldn't read the session", error);
    return null;
  }
  // Left by a sign-out that couldn't remove it, or by an earlier install.
  attempt(() => secrets.remove(KEY));
  return null;
}

// What the cloud gave this app when the person signed in, to say who they are. Null when nobody is signed in.
export const session = createStore<{ token: string | null }>(() => ({ token: kept() }));

// For work that takes a while: call it at the start, and what it returns at the end, to see if the person is still signed in.
export function untilSignedOut(): () => boolean {
  const { token } = session.getState();
  return () => session.getState().token === token;
}

// Throws if the phone can't keep it.
export function beginSession(token: string) {
  try {
    secrets.set(KEY, token);
    signInMark.set(token);
  } catch (error) {
    // Otherwise it can still count at the next start.
    endSession();
    throw error;
  }
  session.setState({ token });
}

// Whether the phone also forgot it for the next start. That's up to the mark, because Android's keychain doesn't say if it
// couldn't remove something.
export function endSession(): boolean {
  session.setState({ token: null });
  const isForgotten = attempt(signInMark.remove);
  attempt(() => secrets.remove(KEY));
  return isForgotten;
}
