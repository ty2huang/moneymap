import { type CategoryBook, listedCategories, listedSubs } from "@moneymap/client/categories/book";
import { ACCOUNT_GROUPS, groupOf } from "@moneymap/client/data/accounts";
import type { Account, Flow } from "@moneymap/client/data/model";
import { iconNamed } from "@moneymap/client/look/icons";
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
      icon: iconNamed(category.icon),
      ...(group && { group }),
    },
    ...listedSubs(book, category, currentId).map(({ id, name }) => ({
      key: id,
      label: name,
      under: category.name,
      ...(group && { group }),
    })),
  ]);

// By group. Disabled ones are left out, except those in keep.
export const accountOptions = (
  accounts: readonly Account[],
  { keep = [], withDisabled = false }: { keep?: readonly string[]; withDisabled?: boolean } = {},
): Option[] =>
  ACCOUNT_GROUPS.flatMap(({ group, label }) =>
    accounts
      .filter((a) => groupOf(a) === group && (withDisabled || !a.disabledOn || keep.includes(a.id)))
      .map(({ id, name }) => ({ key: id, label: name, group: label })),
  );
