import { lacksSub, makeBook } from "../categories/book";
import { roomKey } from "../contributions/rooms";
import type { Member, Records } from "../data/model";
import { PLANS, planOf } from "../data/plans";
import type { Holding, Rooms } from "../data/reports";
import { type Currency, sumText } from "../lib/money";
import type { TransactionRow } from "../transactions/rows";

export type ToSort = {
  // Texts can be the same, because names can.
  key: string;
  text: string;
} & Place;

// Where to do it.
type Place =
  | { page: "accounts" | "contributionLimits" | "holdings" }
  | { page: "transactions"; lacks: Lacking };
export type Lacking = "category" | "subcategory";

// What someone should look at.
export function toSort(
  { transaction, account, category }: Pick<Records, "transaction" | "account" | "category">,
  people: readonly Member[],
  // Undefined until the server has worked them out.
  allHoldings: readonly Holding[] | undefined,
  rooms: Rooms | undefined,
): ToSort[] {
  const holdings = allHoldings?.filter((h) => !account.get(h.accountId)?.disabledOn);
  const ownerless = [...account.values()].flatMap(({ id, name, type, ownerId, disabledOn }) => {
    const plan = planOf({ type });
    return plan && !ownerId && !disabledOn ? [{ id, name, plan }] : [];
  });
  const book = makeBook(category, "default");
  const lacking = (lacks: Lacking, isLacking: (categoryId: string | null) => boolean) => {
    const count = [...transaction.values()].filter((t) => isLacking(t.categoryId)).length;
    return (
      count > 0 && {
        key: `lacks-${lacks}`,
        page: "transactions" as const,
        lacks,
        text: `${count} transaction${count === 1 ? "" : "s"} without a ${lacks}`,
      }
    );
  };
  const missing = new Set(holdings?.filter((h) => h.isMissingTrades).map((h) => h.symbol));
  const unpriced = new Set(holdings?.filter((h) => h.price === null).map((h) => h.symbol));
  const over = (rooms?.people ?? []).filter((r) => r.now && r.now.left < 0);
  const nameOf = (userId: string) =>
    people.find((p) => p.userId === userId)?.name ?? "Former member";

  const items: (ToSort | false)[] = [
    ...over.map(({ plan, userId }) => ({
      key: roomKey({ plan, userId }),
      page: "contributionLimits" as const,
      text: `${nameOf(userId)} is over the ${PLANS[plan].label} limit`,
    })),
    ...ownerless.map(({ id, name, plan }) => ({
      key: id,
      page: "accounts" as const,
      text: `${name} needs an owner. ${PLANS[plan].label}s can’t be joint.`,
    })),
    missing.size > 0 && {
      key: "missing",
      page: "holdings",
      text: `More ${[...missing].join(", ")} sold than bought. A purchase is missing.`,
    },
    unpriced.size > 0 && {
      key: "unpriced",
      page: "holdings",
      text: `No price yet for ${[...unpriced].join(", ")}`,
    },
    lacking("category", (id) => !id),
    lacking("subcategory", (id) => lacksSub(book, id)),
  ];
  return items.filter((item) => item !== false);
}

// Null if nobody owes anything.
export function owedBack(
  rows: readonly Pick<TransactionRow, "owed" | "currency">[],
  home: Currency,
): { text: string; expenses: number } | null {
  const owed = rows.filter((row) => row.owed);
  if (!owed.length) return null;
  const amounts = owed.map(({ owed: cents, currency }) => ({ cents, currency }));
  return { text: `${sumText(amounts, home)} owed back to you`, expenses: owed.length };
}
