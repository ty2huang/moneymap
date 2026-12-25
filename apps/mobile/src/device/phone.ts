import type { Device } from "@moneymap/client/data/client";
import { addNetworkStateListener } from "expo-network";
import { AppState } from "react-native";

// "inactive" is on screen too, such as behind iOS's app switcher.
const isInFront = () => AppState.currentState !== "background";

function watch(onChange: () => void) {
  const inFront = AppState.addEventListener("change", onChange);
  let last = "";
  // Android also calls this when only the strength of the Wi-Fi changes.
  const network = addNetworkStateListener(({ isConnected, isInternetReachable, type }) => {
    const now = isConnected ? `${type} ${isInternetReachable}` : "";
    if (now && now !== last) onChange();
    last = now;
  });
  return () => {
    inFront.remove();
    network.remove();
  };
}

export const phone: Device = {
  isInFront,
  sleepsInBack: true,
  watch: ({ wake }) => watch(wake),
};
