import { type CategoryBook, listedCategories, listedSubs } from "@moneymap/client/categories/book";
import type { Flow } from "@moneymap/client/data/model";
import { Tile } from "../ui/Card";
import { lookOf } from "../ui/hues";
import type { Option } from "../ui/Sheet";

// Categories, each followed by its subcategories. Hidden ones are left out, except the current one.
export const categoryOptions = (
  book: CategoryBook,
  type: Flow,
  currentId: string | null,
  group?: string,
): Option[] =>
  listedCategories(book, type, currentId).flatMap((category) => [
    {
      key: category.id,
      label: category.name,
      image: <Tile {...lookOf(category)} size={32} />,
      ...(group && { group }),
    },
    ...listedSubs(book, category, currentId).map(({ id, name }) => ({
      key: id,
      label: name,
      under: category.name,
      ...(group && { group }),
    })),
  ]);
