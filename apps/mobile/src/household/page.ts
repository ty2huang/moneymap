import type { Page } from "@moneymap/client/data/model";
import { createStore } from "zustand/vanilla";

// The page on screen, which other members see in the web app.
const store = createStore<{ page: Page | null }>(() => ({ page: null }));

export const showPage = (page: Page | null) => store.setState({ page });
export const pageOnScreen = {
  read: () => store.getState().page,
  subscribe: (onChange: () => void) => store.subscribe(onChange),
};
