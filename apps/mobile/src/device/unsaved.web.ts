import type { UnsavedCommit } from "@moneymap/client/data/client";

// Only for looking at the app in a browser during development.
export const unsavedFile = () => ({
  read: (): UnsavedCommit[] => [],
  write: () => {},
  isKept: () => false,
});
