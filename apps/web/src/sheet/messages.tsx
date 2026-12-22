import type { ReactNode } from "react";

export const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

export function deletedText(count: number, noun: string, isPhone: boolean): ReactNode {
  const what = `Deleted ${count} ${noun}${count === 1 ? "" : "s"}.`;
  if (isPhone) return what;
  return (
    <>
      {what} <strong>{MOD}Z</strong> brings {count === 1 ? "it" : "them"} back.
    </>
  );
}

export function skippedText(problems: string[]): string {
  const skipped = problems.length === 1 ? "Skipped a cell" : `Skipped ${problems.length} cells`;
  return `${skipped}. ${problems[0]}`;
}
