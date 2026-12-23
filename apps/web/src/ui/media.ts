import { useState, useSyncExternalStore } from "react";

export const PHONE = "(max-width: 560px)";
export const hasMouse = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;

// The query has to stay the same.
export function useMedia(query: string): boolean {
  const [{ subscribe, read }] = useState(() => {
    const media = window.matchMedia(query);
    return {
      subscribe(onChange: () => void) {
        media.addEventListener("change", onChange);
        return () => media.removeEventListener("change", onChange);
      },
      read: () => media.matches,
    };
  });
  return useSyncExternalStore(subscribe, read);
}
