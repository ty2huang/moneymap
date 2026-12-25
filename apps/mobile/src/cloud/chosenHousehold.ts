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

// Keeps to the household that's shown because the person isn't in the chosen one. Otherwise being let into that one again
// would switch to it, in the middle of what they're doing.
export function chooseFrom(households: readonly { id: string }[]) {
  const { id } = chosenHousehold.getState();
  const [first] = households;
  if (first && !households.some((household) => household.id === id)) openHousehold(first.id);
}

export function openHousehold(id: string) {
  attempt(() => secrets.set(KEY, id));
  chosenHousehold.setState({ id });
}
