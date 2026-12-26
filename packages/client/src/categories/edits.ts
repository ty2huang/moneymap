import { changesTo } from "../data/changes";
import type { Category, CategorySort, Edit, Flow, Records } from "../data/model";
import { uuidv7 } from "../lib/uuid";
import type { CategoryBook } from "./book";
import { type Move, orderEdits, siblingsOf } from "./order";

export interface CategoryValues {
  name: string;
  type: Flow;
  icon: string;
}

export function newCategory(
  book: CategoryBook,
  values: CategoryValues,
  // Null for a category that isn't in another one.
  parentId: string | null,
): Extract<Edit, { op: "create"; kind: "category" }> {
  const id = uuidv7();
  const siblings = siblingsOf(book, { type: values.type, parentId });
  const record: Category = {
    ...values,
    id,
    parentId,
    builtin: false,
    // The server puts it last, whatever is sent here.
    defaultPosition: Math.max(-1, ...siblings.map((x) => x.defaultPosition)) + 1,
    customPosition: null,
    hidden: false,
  };
  return { op: "create", kind: "category", id, record };
}

// Empty if nothing changed. `opened` is as it was when the form opened, because someone else can change it meanwhile.
export function categoryEdits(opened: Category, { name, icon }: CategoryValues): Edit[] {
  const changes = changesTo(opened, { name, icon });
  return changes ? [{ op: "update", kind: "category", id: opened.id, ...changes }] : [];
}

export const sortEdit = (userId: string, categorySort: CategorySort): Edit => ({
  op: "update",
  kind: "memberSettings",
  id: userId,
  patch: { categorySort },
});

// Makes the book's order, with the move if there is one, the household's own, and shows it to this person.
export function customOrderEdits(
  book: CategoryBook,
  { category, memberSettings }: Records,
  userId: string,
  move: Move | null,
): Edit[] {
  // Everyone sees the custom order, except those who chose another sort.
  const own = memberSettings.get(userId)?.categorySort;
  const isSwitching = own === "default" || own === "name";
  return [
    ...orderEdits(book, category, move),
    ...(isSwitching ? [sortEdit(userId, "custom")] : []),
  ];
}

// How many transactions are in it or in its subcategories.
export function countIn(item: Category, book: CategoryBook, { transaction }: Records): number {
  const ids = new Set([item, ...book.subsOf(item)].map(({ id }) => id));
  return [...transaction.values()].filter(({ categoryId }) => categoryId && ids.has(categoryId))
    .length;
}
