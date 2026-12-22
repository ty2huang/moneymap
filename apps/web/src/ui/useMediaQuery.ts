import { useCallback, useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

export const PHONE = "(max-width: 560px)";
/** Touch screens have a date picker of their own, and typing focus brings up a keyboard. */
export const hasMouse = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
