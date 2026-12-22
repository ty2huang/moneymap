import type { Category, CategorySort, Flow, Records } from "../data/model";
import { same } from "../sheet/cells";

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
