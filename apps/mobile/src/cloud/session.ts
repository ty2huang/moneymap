import { createStore } from "zustand/vanilla";
import { secrets } from "../device/secrets";

const KEY = "session";

// What the cloud gave this app when the person signed in, to say who they are. Null when nobody is signed in.
export const session = createStore<{ token: string | null }>(() => ({ token: secrets.get(KEY) }));

export function setSession(token: string | null) {
  if (token) secrets.set(KEY, token);
  else secrets.remove(KEY);
  session.setState({ token });
}
