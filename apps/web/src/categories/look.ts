import { useStore } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

export type View = "pills" | "list";
interface Look {
  view: View;
  // The ids of the categories closed in the list view.
  collapsed: string[];
}

// How this person likes to see the page, remembered on this device.
const store = createStore<Look>()(
  persist((): Look => ({ view: "pills", collapsed: [] }), {
    name: "moneymap.categories-view.v1",
    storage: createJSONStorage(() => localStorage),
  }),
);

export const useLook = () => useStore(store);
export const setView = (view: View) => store.setState({ view });
export const setCollapsed = (ids: string[], isCollapsed: boolean) =>
  store.setState(({ collapsed }) => ({ collapsed: withCollapsed(collapsed, ids, isCollapsed) }));

export const withCollapsed = (collapsed: string[], ids: string[], isCollapsed: boolean) => [
  ...collapsed.filter((id) => !ids.includes(id)),
  ...(isCollapsed ? ids : []),
];
