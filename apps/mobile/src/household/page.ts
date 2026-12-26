import type { Page } from "@moneymap/client/data/model";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { createStore } from "zustand/vanilla";

// The page on screen, which other members see in the web app.
const store = createStore<{ page: Page | null }>(() => ({ page: null }));

export const pageOnScreen = {
  read: () => store.getState().page,
  subscribe: (onChange: () => void) => store.subscribe(onChange),
};

// For a page of the router's. Null for one that the web app doesn't have.
export const useShownAs = (page: Page | null) =>
  useFocusEffect(useCallback(() => store.setState({ page }), [page]));
