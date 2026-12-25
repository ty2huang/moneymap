import { createStore } from "zustand/vanilla";
import { secrets } from "../device/secrets";

const KEY = "household";

// The phone only has to remember it for the next start, so it works without the keychain too.
function attempt<T>(use: () => T): T | null {
  try {
    return use();
  } catch (error) {
    console.error("Couldn't use the keychain for the household", error);
    return null;
  }
}

// The one that's open, if the person is still in it.
export const chosenHousehold = createStore<{ id: string | null }>(() => ({
  id: attempt(() => secrets.get(KEY)),
}));

export function openHousehold(id: string) {
  attempt(() => secrets.set(KEY, id));
  chosenHousehold.setState({ id });
}
