import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

// Whether this person has Getting started open, remembered on this device. Apart for once every step is done, so that it
// folds then even if they had opened it before.
export type Phase = "unfinished" | "finished";
type Fold = Record<Phase, boolean>;

const store = createStore<Fold>()(
  persist((): Fold => ({ unfinished: true, finished: false }), {
    name: "moneymap.getting-started.v1",
    storage: createJSONStorage(() => localStorage),
  }),
);

export const useIsOpen = (phase: Phase) => useStore(store, (fold) => fold[phase]);
export const setIsOpen = (phase: Phase, isOpen: boolean) => store.setState({ [phase]: isOpen });
