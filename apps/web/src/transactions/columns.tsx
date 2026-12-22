/* The Transactions sheet's columns: how each cell looks, and what typing in it changes. */
import type { Account, Flow } from "../data/model";
import { centsText, money, parseMoney } from "../lib/money";
import {
  accountOptions,
  Clipped,
  dateColumn,
  Ghost,
  Need,
  parseAccount,
  same,
} from "../sheet/cells";
import type { Column, FilterItem } from "../sheet/types";
import { Icon, iconNamed } from "../ui/Icon";
import {
  type CategoryBook,
  findCategory,
  findSub,
  listedCategories,
  listedSubs,
  setCategory,
  setType,
} from "./categories";
import { LinkPill } from "./LinkPill";
import { signedCents, type TransactionPatch, type TransactionRow, toReimburse } from "./rows";

export const TYPES: Record<Flow, string> = { income: "Income", expense: "Expense" };
const FLOWS: Flow[] = ["income", "expense"];

export interface SheetContext {
  book: CategoryBook;
  accounts: Account[];
  accountName: (id: string) => string;
  /** The rows as they are now, for suggestions. */
  getRows: () => readonly TransactionRow[];
  canEdit: boolean;
  openLinks: (id: string) => void;
}

const signedText = (cents: number | null) =>
  cents === null ? "" : `${cents > 0 ? "+" : ""}${centsText(cents)}`;

export const Amount = ({ row }: { row: TransactionRow }) => (
  <span className={row.type === "income" ? "is-in" : ""}>
    {money(signedCents(row) ?? 0, row.currency, { signed: true })}
  </span>
);

/* ---------- Payees ---------- */

const newestFirst = (rows: readonly TransactionRow[]) =>
  [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

/** The last transaction with each payee, newest first. */
export function payeesOf(rows: readonly TransactionRow[]): TransactionRow[] {
  const seen = new Map<string, TransactionRow>();
  for (const row of newestFirst(rows)) {
    const key = row.payee.toLowerCase();
    if (key && !seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()];
}

/**
 * The category last used for the same payee. Fills in blanks only. While the row is still an expense without an amount, which is
 * how every row starts, a payee who has only ever paid you makes it income.
 */
export function usualCategory(
  rows: readonly TransactionRow[],
  payee: string,
  row: Pick<TransactionRow, "type" | "categoryId" | "amount">,
  isTypeGiven = false,
): TransactionPatch {
  if (row.categoryId) return {};
  const past = newestFirst(rows.filter((x) => x.categoryId && same(x.payee, payee)));
  const mayBeIncome = !isTypeGiven && row.type === "expense" && row.amount === null;
  const usual = past.find((x) => x.type === row.type) ?? (mayBeIncome ? past[0] : undefined);
  return usual ? { type: usual.type, categoryId: usual.categoryId } : {};
}

/* ---------- Columns ---------- */

/** The same words as the pills, for the filter. */
function linkState(row: TransactionRow): FilterItem | null {
  if (row.reimbursable) {
    return row.owed ? { key: "owed", label: "Owed" } : { key: "done", label: "Paid back" };
  }
  return row.linked ? { key: "linked", label: "Linked income" } : null;
}

type TransactionColumn = Column<TransactionRow, TransactionPatch>;

export function transactionColumns(context: SheetContext): TransactionColumn[] {
  const { book, accounts, accountName, getRows, canEdit, openLinks } = context;
  const inListOrder = (a: FilterItem, b: FilterItem) => book.placeOf(a.key) - book.placeOf(b.key);
  const categoryName = (row: TransactionRow) => book.categoryOf(row.categoryId)?.name ?? "";
  const subName = (row: TransactionRow) => book.subOf(row.categoryId)?.name ?? "";
  return [
    dateColumn<TransactionRow>(),
    {
      key: "type",
      label: "Type",
      width: 86,
      render: (row) => (row.isNew ? <Ghost text={TYPES[row.type]} /> : TYPES[row.type]),
      text: (row) => TYPES[row.type],
      options: (row) =>
        FLOWS.map((type) => ({
          label: TYPES[type],
          patch: setType(book, row, type),
          isCurrent: row.type === type,
        })),
      parse(text, row) {
        const type = FLOWS.find((x) => same(TYPES[x], text) || same(`${TYPES[x]}s`, text));
        return type
          ? { patch: setType(book, row, type) }
          : { error: `“${text}” isn’t a type. Use Income or Expense.` };
      },
      clear: () => null,
      required: "Every transaction is either income or an expense.",
      filter: { item: (row) => ({ key: row.type, label: TYPES[row.type] }) },
      sortBy: (row) => TYPES[row.type],
    },
    {
      key: "payee",
      label: "Paid to / from",
      width: 142,
      isFree: true,
      render: (row) =>
        row.isNew ? <Ghost text="New transaction" /> : <Clipped text={row.payee} />,
      text: (row) => row.payee,
      options: (row) =>
        payeesOf(getRows()).map(({ payee, categoryId }) => ({
          label: payee,
          meta: book.pathOf(categoryId),
          patch: { payee, ...usualCategory(getRows(), payee, row) },
        })),
      parse: (text, row, { given }) => ({
        patch: { payee: text, ...usualCategory(getRows(), text, row, given.includes("type")) },
      }),
      clear: () => ({ payee: "" }),
      filter: { text: (row) => row.payee },
      sortBy: (row) => row.payee,
    },
    {
      key: "category",
      label: "Category",
      width: 138,
      render(row) {
        const category = book.categoryOf(row.categoryId);
        if (!category) return null;
        return (
          <span className="cell-cat" title={category.name}>
            <Icon name={iconNamed(category.icon)} size={14} />
            <span>{category.name}</span>
          </span>
        );
      },
      text: categoryName,
      /* Lists the categories for the row's type. Searching also finds subcategories, and the other type's. */
      options(row) {
        const current = book.categoryOf(row.categoryId);
        const types = [row.type, ...FLOWS.filter((x) => x !== row.type)];
        return types.flatMap((type) =>
          listedCategories(book, type, row.categoryId).flatMap((category) => {
            const icon = iconNamed(category.icon);
            const isCurrent = category === current;
            return [
              {
                label: category.name,
                icon,
                meta: type === row.type ? "" : TYPES[type],
                patch: setCategory(book, row, category),
                isCurrent,
                isSearchOnly: type !== row.type && !isCurrent,
              },
              ...listedSubs(book, category, null).map((sub) => ({
                label: sub.name,
                icon,
                meta: category.name,
                patch: setCategory(book, row, sub),
                isSearchOnly: true,
              })),
            ];
          }),
        );
      },
      parse(text, row) {
        const found = findCategory(book, row, text);
        return found
          ? { patch: setCategory(book, row, found) }
          : { error: `There’s no category called “${text}”.` };
      },
      clear: () => ({ categoryId: null }),
      filter: {
        item(row) {
          const category = book.categoryOf(row.categoryId);
          return category ? { key: category.id, label: category.name } : null;
        },
        compare: inListOrder,
        nameOf: (key) => book.get(key)?.name ?? "",
      },
      sortBy: categoryName,
    },
    {
      key: "subcategory",
      label: "Subcategory",
      width: 140,
      none: "This category has no subcategories.",
      render: (row) => <Clipped text={subName(row)} />,
      text: subName,
      options(row) {
        const own = book.categoryOf(row.categoryId);
        const from = own ? [own] : listedCategories(book, row.type, null);
        return from.flatMap((category) =>
          listedSubs(book, category, row.categoryId).map((sub) => ({
            label: sub.name,
            group: own ? undefined : category.name,
            meta: own ? undefined : category.name,
            patch: setCategory(book, row, sub),
            isCurrent: sub.id === row.categoryId,
          })),
        );
      },
      parse(text, row) {
        const found = findSub(book, row, text);
        if (found) return { patch: setCategory(book, row, found) };
        const own = categoryName(row);
        return {
          error: own
            ? `${own} has no subcategory called “${text}”.`
            : `There’s no subcategory called “${text}”.`,
        };
      },
      clear: (row) => ({ categoryId: book.categoryOf(row.categoryId)?.id ?? null }),
      filter: {
        item(row) {
          const sub = book.subOf(row.categoryId);
          return sub ? { key: sub.id, label: sub.name, group: categoryName(row) } : null;
        },
        compare: inListOrder,
        nameOf: (key) => book.get(key)?.name ?? "",
      },
      sortBy: subName,
    },
    {
      key: "amount",
      label: "Amount",
      width: 124,
      isNumeric: true,
      help: (
        <>
          <span className="tip-row">
            Type the number. Expenses show as <strong>−</strong> and income as <strong>+</strong>.
          </span>
          <span className="tip-row">Typing or pasting a − or + changes the type to match.</span>
        </>
      ),
      render(row) {
        if (row.isNew) return <Ghost text="0.00" />;
        return row.amount === null ? <Need text="Add amount" /> : <Amount row={row} />;
      },
      text: (row) => signedText(signedCents(row)),
      editText: (row) => (row.amount === null ? "" : centsText(row.amount)),
      /* In a pasted column where only some amounts have a sign, the others are positive. */
      parse(text, row, { signed, given }) {
        const read = parseMoney(text);
        if (!read) return { error: `“${text}” isn’t an amount.` };
        if (!read.cents) return { error: "Enter an amount other than zero." };
        const hasSign = read.signed || (signed && !given.includes("type"));
        const type = read.cents < 0 ? "expense" : "income";
        return {
          patch: { amount: Math.abs(read.cents), ...(hasSign && setType(book, row, type)) },
        };
      },
      clear: () => ({ amount: null }),
      cents(row) {
        const cents = signedCents(row);
        return cents === null ? null : { cents, currency: row.currency };
      },
      filter: { cents: signedCents },
      sortBy: signedCents,
    },
    {
      key: "account",
      label: "Account",
      width: 144,
      none: "Add an account first.",
      render: (row) => {
        const name = accountName(row.accountId);
        return row.isNew ? <Ghost text={name} /> : <Clipped text={name} />;
      },
      text: (row) => accountName(row.accountId),
      options: (row) => accountOptions(accounts, row.accountId),
      parse: (text) => parseAccount(accounts, text),
      clear: () => null,
      required: "A transaction needs an account.",
      filter: {
        item: (row) => ({ key: row.accountId, label: accountName(row.accountId) }),
        nameOf: accountName,
      },
      sortBy: (row) => accountName(row.accountId),
    },
    {
      key: "description",
      label: "Description",
      width: 110,
      isFlexible: true,
      render: (row) => <Clipped text={row.description} />,
      text: (row) => row.description,
      parse: (text) => ({ patch: { description: text } }),
      clear: () => ({ description: "" }),
      filter: { text: (row) => row.description },
      sortBy: (row) => row.description,
    },
    {
      key: "reimbursable",
      label: "Reimbursable",
      width: 172,
      isNumeric: true,
      isHighFirst: true,
      help: (
        <>
          <span className="tip-row">
            The part of an expense someone will pay you back. Type an amount, or a share such as
            50%.
          </span>
          <span className="tip-row">
            When the money arrives, add it as income and click <strong>Owed</strong> to link it. The
            income then shows how much of it pays you back, as −.
          </span>
        </>
      ),
      render(row) {
        if (row.isNew) return null;
        const cents = toReimburse(row);
        return (
          <span className="cell-reimb">
            <LinkPill row={row} book={book} canEdit={canEdit} onOpen={openLinks} />
            {cents !== null && <span>{money(cents, row.currency, { signed: true })}</span>}
          </span>
        );
      },
      text: (row) => signedText(toReimburse(row)),
      editText: (row) => (row.reimbursable ? centsText(row.reimbursable) : ""),
      parse(text, row) {
        const share = /^[+-]?(\d+(?:\.\d+)?)\s*%$/.exec(text)?.[1];
        const cents = share
          ? Math.round(((row.amount ?? 0) * Number(share)) / 100)
          : parseMoney(text)?.cents;
        if (cents === undefined) return { error: `“${text}” isn’t an amount.` };
        if (row.type === "income") {
          /* What income pays back comes from its links. */
          return cents < 0 ? { patch: {} } : { error: "Only expenses can be reimbursable." };
        }
        if (row.amount === null) return { error: "Enter the amount first." };
        return { patch: { reimbursable: Math.abs(cents) } };
      },
      clear: () => ({ reimbursable: 0 }),
      cents(row) {
        const cents = toReimburse(row);
        return cents === null ? null : { cents, currency: row.currency };
      },
      filter: { cents: toReimburse, item: linkState },
      sortBy: toReimburse,
    },
  ];
}
