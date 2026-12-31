import type { Category, CategorySort, Flow, Records } from "../data/model";

export interface CategoryBook {
  categories: Category[];
  subsOf: (category: Category) => Category[];
  get: (id: string | null) => Category | undefined;
  categoryOf: (id: string | null) => Category | undefined;
  subOf: (id: string | null) => Category | undefined;
  placeOf: (id: string) => number;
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

export const listedCategories = (book: CategoryBook, type: Flow, currentId: string | null) =>
  book.categories.filter(
    (x) => x.type === type && (!x.hidden || x.id === book.categoryOf(currentId)?.id),
  );
export const listedSubs = (book: CategoryBook, category: Category, currentId: string | null) =>
  book.subsOf(category).filter((x) => !x.hidden || x.id === currentId);

// Whether something is in a category, but in none of the subcategories that it could be in.
export function lacksSub(book: CategoryBook, id: string | null): boolean {
  const found = book.get(id);
  return found !== undefined && book.subsOf(found).some((sub) => !sub.hidden);
}

// Whether something still needs a category, or a subcategory of the one it has.
export const isUnsorted = (book: CategoryBook, id: string | null) =>
  !book.get(id) || lacksSub(book, id);

export const hasCustomOrder = (records: Records["category"]) =>
  [...records.values()].some((x) => x.customPosition !== null);

export function sortInUse(records: Records, userId: string): CategorySort {
  const chosen = records.memberSettings.get(userId)?.categorySort ?? "custom";
  return chosen === "custom" && !hasCustomOrder(records.category) ? "default" : chosen;
}
