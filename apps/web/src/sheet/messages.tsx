import type { ReactNode } from "react";
import type { Block, SkippedRow } from "./blocks";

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

export function skippedText(
  kind: Block<unknown>["kind"],
  rows: SkippedRow[],
  problems: string[],
): string {
  const messages: string[] = [];
  const [first] = rows;
  if (first) {
    const numbers = rows
      .slice(0, 5)
      .map(({ row }) => row)
      .join(", ");
    const more = rows.length > 5 ? ` and ${rows.length - 5} more` : "";
    const which = rows.length === 1 ? "row" : "rows";
    messages.push(`Skipped ${which} ${numbers}${more} in the ${kind}. ${first.reason}`);
  }
  if (problems.length) {
    const count = kind === "clear" ? new Set(problems).size : problems.length;
    messages.push(`Skipped ${count === 1 ? "a cell" : `${count} cells`}. ${problems[0]}`);
  }
  return messages.join(" ");
}
