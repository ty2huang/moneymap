import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

// Whether this person has the chart open, remembered on this device.
const store = createStore<{ isOpen: boolean }>()(
  persist((): { isOpen: boolean } => ({ isOpen: true }), {
    name: "moneymap.breakdown-chart.v1",
    storage: createJSONStorage(() => localStorage),
  }),
);

export const useIsChartOpen = () => useStore(store, ({ isOpen }) => isOpen);
export const setIsChartOpen = (isOpen: boolean) => store.setState({ isOpen });
