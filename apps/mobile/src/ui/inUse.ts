import { useSyncExternalStore } from "react";
import { Keyboard } from "react-native";
import { createStore, useStore } from "zustand";

const store = createStore(() => ({ openSheets: 0 }));
const count = (change: 1 | -1) =>
  store.setState(({ openSheets }) => ({ openSheets: openSheets + change }));

// For the ref of a class component in a sheet. React Native's View doesn't call what this returns in browsers.
export function sheetIsOpen() {
  count(1);
  return () => count(-1);
}

function subscribe(onChange: () => void) {
  const watching = [
    Keyboard.addListener("keyboardDidShow", onChange),
    Keyboard.addListener("keyboardDidHide", onChange),
  ];
  return () => {
    for (const one of watching) one.remove();
  };
}

// Whether a sheet that opens by itself would get in the way of what the person is doing, such as take what they type.
export function useIsAppInUse(): boolean {
  const isTyping = useSyncExternalStore(subscribe, () => Keyboard.isVisible());
  const hasSheet = useStore(store, ({ openSheets }) => openSheets > 0);
  return isTyping || hasSheet;
}
