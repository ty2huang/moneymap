import type { Device } from "@moneymap/client/data/client";

const households = new Set<() => boolean>();

// Of the household that's open. They're only in this page, so they're lost if it closes.
export const hasUnsavedEdits = () => [...households].some((hasUnsaved) => hasUnsaved());

export const browser: Device = {
  isInFront: () => document.visibilityState !== "hidden",
  watch({ wake, hasUnsaved }) {
    const warnIfUnsaved = (e: BeforeUnloadEvent) => {
      if (hasUnsaved()) e.preventDefault();
    };
    households.add(hasUnsaved);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => {
      households.delete(hasUnsaved);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("beforeunload", warnIfUnsaved);
    };
  },
};
