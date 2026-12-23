import type { CategoryBook } from "../categories/book";
import type { Category, Flow } from "../data/model";
import { same } from "../sheet/cells";

interface Has {
  type: Flow;
  categoryId: string | null;
}
type Chosen = Partial<Has>;

export function setType(book: CategoryBook, row: Has, type: Flow): Chosen {
  const category = book.get(row.categoryId);
  return { type, ...(category && category.type !== type && { categoryId: null }) };
}
export const setCategory = (book: CategoryBook, row: Has, chosen: Category): Chosen =>
  book.categoryOf(row.categoryId)?.id === chosen.id
    ? {}
    : { type: chosen.type, categoryId: chosen.id };

const pick = (matches: Category[], type: Flow) =>
  matches.find((x) => x.type === type) ?? matches[0];

export function findCategory(book: CategoryBook, row: Has, text: string): Category | undefined {
  const [name = "", sub] = text.split(/\s*[›>]\s*/);
  const category = pick(
    book.categories.filter((x) => same(x.name, name)),
    row.type,
  );
  const found = sub && category && book.subsOf(category).find((x) => same(x.name, sub));
  return found || category;
}
export function findSub(book: CategoryBook, row: Has, text: string): Category | undefined {
  const own = book.categoryOf(row.categoryId);
  return pick(
    (own ? [own] : book.categories).flatMap(book.subsOf).filter((x) => same(x.name, text)),
    row.type,
  );
}
