import type { UnsavedCommit } from "@moneymap/client/data/client";

// Only for looking at the app in a browser during development.
export const letGoOfUnsaved = () => 0;
export const unsavedFile = () => ({
  read: (): UnsavedCommit[] => [],
  write: () => {},
  isKept: () => false,
});
