import type { Device } from "@moneymap/client/data/client";

export const browser: Device = {
  isInFront: () => document.visibilityState !== "hidden",
  watch({ wake, hasUnsaved }) {
    const warnIfUnsaved = (e: BeforeUnloadEvent) => {
      if (hasUnsaved()) e.preventDefault();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("beforeunload", warnIfUnsaved);
    };
  },
};
