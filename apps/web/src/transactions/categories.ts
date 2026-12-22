/* Categories and their subcategories, in the order this person sees them. */
import type { Category, CategorySort, Flow, Records } from "../data/model";
import { same } from "../sheet/cells";

export interface CategoryBook {
  /** Without the subcategories. */
  categories: Category[];
  subsOf: (category: Category) => Category[];
  get: (id: string | null) => Category | undefined;
  /** The category of a transaction, whether or not it also has a subcategory. */
  categoryOf: (id: string | null) => Category | undefined;
  subOf: (id: string | null) => Category | undefined;
  /** Where it is on the list. */
  placeOf: (id: string) => number;
  /** "Food › Groceries" */
  pathOf: (id: string | null) => string;
}

function comparer(sort: CategorySort) {
  const byDefault = (a: Category, b: Category) => a.defaultPosition - b.defaultPosition;
  if (sort === "name") return (a: Category, b: Category) => a.name.localeCompare(b.name);
  if (sort === "default") return byDefault;
  return (a: Category, b: Category) =>
    (a.customPosition ?? Number.MAX_SAFE_INTEGER) - (b.customPosition ?? Number.MAX_SAFE_INTEGER) ||
    byDefault(a, b);
}

export function makeBook(records: Records["category"], sort: CategorySort): CategoryBook {
  const compare = comparer(sort);
  const typeOrder = (x: Category) => (x.type === "expense" ? 0 : 1);
  const all = [...records.values()].sort((a, b) => typeOrder(a) - typeOrder(b) || compare(a, b));
  const categories = all.filter((x) => !x.parentId);
  const subs = new Map<string, Category[]>(categories.map((x) => [x.id, []]));
  for (const x of all) if (x.parentId) subs.get(x.parentId)?.push(x);

  const get = (id: string | null) => (id ? records.get(id) : undefined);
  const subsOf = ({ id }: Category) => subs.get(id) ?? [];
  const places = new Map(categories.flatMap((x) => [x, ...subsOf(x)]).map((x, i) => [x.id, i]));
  const categoryOf = (id: string | null) => {
    const found = get(id);
    return found?.parentId ? get(found.parentId) : found;
  };
  const subOf = (id: string | null) => {
    const found = get(id);
    return found?.parentId ? found : undefined;
  };
  return {
    categories,
    subsOf,
    get,
    categoryOf,
    subOf,
    placeOf: (id) => places.get(id) ?? Number.MAX_SAFE_INTEGER,
    pathOf: (id) =>
      [categoryOf(id)?.name, subOf(id)?.name].filter((name) => name !== undefined).join(" › "),
  };
}

/** The categories to offer for a type: those that aren't hidden, and the one it has. */
export const listedCategories = (book: CategoryBook, type: Flow, currentId: string | null) =>
  book.categories.filter(
    (x) => x.type === type && (!x.hidden || x.id === book.categoryOf(currentId)?.id),
  );
export const listedSubs = (book: CategoryBook, category: Category, currentId: string | null) =>
  book.subsOf(category).filter((x) => !x.hidden || x.id === currentId);

/* ---------- What choosing one changes ----------
 * A category is either for income or for expenses, so choosing one sets the type. Changing the type clears a category that no
 * longer fits.
 */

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
  /* Choosing the category it's already in keeps its subcategory. */
  book.categoryOf(row.categoryId)?.id === chosen.id
    ? {}
    : { type: chosen.type, categoryId: chosen.id };

/** The same name can be used for income and for expenses, so the row's type decides. */
const pick = (matches: Category[], type: Flow) =>
  matches.find((x) => x.type === type) ?? matches[0];

/** Reads a category's name, or "Category › Subcategory". */
export function findCategory(book: CategoryBook, row: Has, text: string): Category | undefined {
  const [name = "", sub] = text.split(/\s*[›>]\s*/);
  const category = pick(
    book.categories.filter((x) => same(x.name, name)),
    row.type,
  );
  const found = sub && category && book.subsOf(category).find((x) => same(x.name, sub));
  return found || category;
}
/** In the row's own category, if it has one. */
export function findSub(book: CategoryBook, row: Has, text: string): Category | undefined {
  const own = book.categoryOf(row.categoryId);
  return pick(
    (own ? [own] : book.categories).flatMap(book.subsOf).filter((x) => same(x.name, text)),
    row.type,
  );
}
