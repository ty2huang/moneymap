import type { Left } from "../data/history";

const NOUNS = {
  cell: ["cell", "cells"],
  row: ["row", "rows"],
  link: ["reimbursement link", "reimbursement links"],
} as const;

const inWords = (list: string[]) =>
  list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : (list[0] ?? "");

/** What undo or redo left alone, such as "1 cell that Sam has changed since." nameOf: "you" for the person themselves. */
export function leftText(left: Left[], nameOf: (userId: string | undefined) => string): string {
  const counts = (list: Left[]) =>
    inWords(
      (["cell", "row", "link"] as const).flatMap((what) => {
        const n = list.filter((x) => x.what === what).length;
        return n ? [`${n} ${NOUNS[what][n === 1 ? 0 : 1]}`] : [];
      }),
    );
  const since = (list: Left[], verb: string) => {
    if (!list.length) return [];
    const names = [...new Set(list.map((x) => nameOf(x.by)))];
    const have = names.length > 1 || names[0] === "you" ? "have" : "has";
    return [`${counts(list)} that ${inWords(names)} ${have} ${verb} since`];
  };
  const others = left.filter((x) => !x.reason);
  const ruled = left.filter((x) => x.reason);
  const parts = [
    ...since(
      others.filter((x) => !x.gone),
      "changed",
    ),
    ...since(
      others.filter((x) => x.gone),
      "deleted",
    ),
    ...(ruled.length
      ? [`${counts(ruled)} that no longer fit${ruled.length === 1 ? "s" : ""}`]
      : []),
  ];
  return `${inWords(parts)}.${ruled[0] ? ` ${ruled[0].reason}` : ""}`;
}
