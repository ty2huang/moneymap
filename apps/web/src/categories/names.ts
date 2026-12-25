import type { CategoryBook } from "@moneymap/client/categories/book";
import type { Category } from "@moneymap/client/data/model";
import { same } from "@moneymap/client/lib/words";
import { siblingsOf } from "./order";

export const MAX_NAME = 40;

export function nameProblem(
  book: CategoryBook,
  // Without an id for a new one.
  item: Pick<Category, "type" | "parentId" | "name"> & { id?: string },
): string | undefined {
  if (!item.name.trim()) return "Enter a name.";
  const clash = siblingsOf(book, item).find((x) => x.id !== item.id && same(x.name, item.name));
  if (!clash) return undefined;
  const parent = book.get(item.parentId);
  const where = parent
    ? `${parent.name} already has “${clash.name}”`
    : `There’s already an ${item.type} category called “${clash.name}”`;
  return clash.hidden ? `${where}, but it’s hidden. Unhide it instead.` : `${where}.`;
}
