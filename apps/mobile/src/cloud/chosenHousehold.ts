import { createStore } from "zustand/vanilla";
import { secrets } from "../device/secrets";

const KEY = "household";

// The one that's open, if the person is still in it.
export const chosenHousehold = createStore<{ id: string | null }>(() => ({ id: secrets.get(KEY) }));

export function openHousehold(id: string) {
  secrets.set(KEY, id);
  chosenHousehold.setState({ id });
}
