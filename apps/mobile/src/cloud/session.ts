import { createStore } from "zustand/vanilla";
import { secrets } from "../device/secrets";

const KEY = "session";

function kept(): string | null {
  try {
    return secrets.get(KEY);
  } catch (error) {
    console.error("Couldn't read the session", error);
    return null;
  }
}

// What the cloud gave this app when the person signed in, to say who they are. Null when nobody is signed in.
export const session = createStore<{ token: string | null }>(() => ({ token: kept() }));

// Throws if the phone can't keep it.
export function beginSession(token: string) {
  secrets.set(KEY, token);
  session.setState({ token });
}

export function endSession() {
  session.setState({ token: null });
  try {
    secrets.remove(KEY);
  } catch (error) {
    console.error("Couldn't remove the session", error);
  }
}
