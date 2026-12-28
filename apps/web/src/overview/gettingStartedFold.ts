import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";
import { type Household, useHousehold } from "../app/household";

// Whether Getting started is open, remembered on this device. Apart for once every step is done, so that it folds then
// even if it was opened before.
export type Phase = "unfinished" | "finished";
type Fold = Partial<Record<Phase, boolean>>;

// By the household and the person, because several can use this browser.
const store = createStore<Record<string, Fold>>()(
  persist(() => ({}), {
    name: "moneymap.getting-started.v1",
    storage: createJSONStorage(() => localStorage),
  }),
);

const keyOf = ({ id, me }: Household) => `${id ?? ""}/${me.userId}`;

export function useFold(phase: Phase) {
  const key = keyOf(useHousehold());
  const isOpen = useStore(store, (folds) => folds[key]?.[phase] ?? phase === "unfinished");
  const setIsOpen = (now: Phase, isOpen: boolean) => {
    // Another tab can have saved some since, and this saves all of them.
    void store.persist.rehydrate();
    store.setState((folds) => ({ [key]: { ...folds[key], [now]: isOpen } }));
  };
  return [isOpen, setIsOpen] as const;
}

export const forgetFolds = () => store.setState({}, true);
