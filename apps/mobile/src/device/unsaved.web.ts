import type { UnsavedCommit } from "@moneymap/client/data/client";

// Only for looking at the app in a browser during development.
export const unsavedAtRisk = () => 0;
export const letGoOfUnsaved = () => 0;

export function unsavedFile() {
  let count = 0;
  return {
    read: (): UnsavedCommit[] => [],
    write(commits: UnsavedCommit[]) {
      count = commits.length;
      return true;
    },
    atRisk: () => count,
  };
}
