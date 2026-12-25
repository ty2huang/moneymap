import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import { addNetworkStateListener } from "expo-network";
import { AppState, Platform } from "react-native";

// In a browser, TanStack Query knows these by itself.
if (Platform.OS !== "web") {
  focusManager.setEventListener((setFocused) => {
    const watching = AppState.addEventListener("change", (state) => setFocused(state === "active"));
    return () => watching.remove();
  });
  onlineManager.setEventListener((setOnline) => {
    const watching = addNetworkStateListener(({ isConnected }) => setOnline(isConnected ?? true));
    return () => watching.remove();
  });
}

export const queries = new QueryClient({
  // Otherwise something that a person does while the phone is offline waits without a word until it's online.
  defaultOptions: { mutations: { networkMode: "always" } },
});
