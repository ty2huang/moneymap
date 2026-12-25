import type { Category } from "@moneymap/client/data/model";
import type { FilterItem } from "../sheet/types";
import type { PivotRow } from "./pivot";

type Categories = ReadonlyMap<string, Category>;

// Only whole categories can be left out here. A subcategory that already is, is a choice too, so it
// can be put back.
export function choicesOf(
  sections: readonly PivotRow[],
  categories: Categories,
  hidden: readonly string[],
): FilterItem[] {
  return sections.flatMap(({ rows, label: group }) =>
    rows
      .filter(({ id }) => categories.has(id))
      .flatMap(({ id, label, rows: subs }) => [
        { key: id, label, group },
        ...subs
          .filter((sub) => !hidden.includes(id) && hidden.includes(sub.id))
          .map((sub) => ({ key: sub.id, label: `${label}: ${sub.label}`, group })),
      ]),
  );
}

// What's left out once only these choices are ticked.
export function hiddenAfter(
  ticked: readonly string[],
  choices: readonly FilterItem[],
  categories: Categories,
  hidden: readonly string[],
): string[] {
  const isPutBack = (id: string | null | undefined) =>
    id != null && hidden.includes(id) && ticked.includes(id);
  // Those that aren't choices now stay left out, unless their whole category is put back.
  const others = hidden.filter(
    (id) => !choices.some(({ key }) => key === id) && !isPutBack(categories.get(id)?.parentId),
  );
  return [...others, ...choices.map(({ key }) => key).filter((key) => !ticked.includes(key))];
}
