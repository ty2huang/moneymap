import { type CategoryBook, makeBook } from "@moneymap/client/categories/book";
import type { Category, Edit, Records } from "@moneymap/client/data/model";
import type { Place } from "../ui/useSortable";

export interface Move {
  id: string;
  to: Place;
}

export function siblingsOf(
  book: CategoryBook,
  { type, parentId }: Pick<Category, "type" | "parentId">,
): Category[] {
  const parent = book.get(parentId);
  return parent ? book.subsOf(parent) : book.categories.filter((x) => x.type === type);
}

// The lists that things are ordered within, by type for categories and by category for
// subcategories.
const listsOf = (book: CategoryBook) =>
  new Map<string, Category[]>([
    ["expense", siblingsOf(book, { type: "expense", parentId: null })],
    ["income", siblingsOf(book, { type: "income", parentId: null })],
    ...book.categories.map((x) => [x.id, book.subsOf(x)] as const),
  ]);

function withMove(list: Category[], { id, to }: Move): Category[] {
  const item = list.find((x) => x.id === id);
  const rest = list.filter((x) => x.id !== id);
  const index = rest.findIndex((x) => x.id === ("before" in to ? to.before : to.after));
  if (!item || index < 0) return list;
  return rest.toSpliced("before" in to ? index : index + 1, 0, item);
}

// Makes the book's order, with the move if there is one, the household's custom order. Empty if it
// already is.
export function orderEdits(
  book: CategoryBook,
  records: Records["category"],
  move: Move | null = null,
): Edit[] {
  const customLists = listsOf(makeBook(records, "custom"));
  return [...listsOf(book)].flatMap(([key, list]): Edit[] => {
    const wanted = move ? withMove(list, move) : list;
    if (wanted.every(({ id }, i) => customLists.get(key)?.[i]?.id === id)) return [];
    return wanted.flatMap((x, customPosition): Edit[] =>
      x.customPosition === customPosition
        ? []
        : [{ op: "update", kind: "category", id: x.id, patch: { customPosition } }],
    );
  });
}
