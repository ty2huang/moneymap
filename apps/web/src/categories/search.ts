import type { CategoryBook } from "@moneymap/client/categories/book";
import { siblingsOf } from "@moneymap/client/categories/order";
import type { Category, Flow } from "@moneymap/client/data/model";

interface Search {
  q: string;
  isShowingHidden: boolean;
  // It stays with everything in it, so that what's added doesn't vanish when it doesn't match.
  addingTo: string | null;
}

interface Found {
  categoriesOf: (type: Flow) => Category[];
  subsOf: (category: Category) => Category[];
}

// Without anything to search for, it finds everything.
export function searchCategories(
  book: CategoryBook,
  { q, isShowingHidden, addingTo }: Search,
): Found {
  const text = q.trim().toLowerCase();
  const isShown = ({ hidden }: Category) => isShowingHidden || !hidden;
  const hasName = ({ name }: Category) => name.toLowerCase().includes(text);
  // A category that's found by its own name shows everything in it.
  const isWhole = (category: Category) => hasName(category) || category.id === addingTo;
  const subsOf = (category: Category) =>
    book.subsOf(category).filter((sub) => isShown(sub) && (isWhole(category) || hasName(sub)));
  return {
    subsOf,
    categoriesOf: (type) =>
      siblingsOf(book, { type, parentId: null }).filter(
        (x) => isShown(x) && (isWhole(x) || subsOf(x).length > 0),
      ),
  };
}
