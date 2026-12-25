import { percentText } from "@moneymap/client/accounts/accountFields";
import type { CategoryBook } from "@moneymap/client/categories/book";
import { ACCOUNT_TYPES, groupOf, isOwed } from "@moneymap/client/data/accounts";
import { ASSET_TYPES } from "@moneymap/client/data/assets";
import type { Kind, Member, Records, RecordTypes } from "@moneymap/client/data/model";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { priceText, sharesText } from "@moneymap/client/lib/shares";
import { TYPES } from "@moneymap/client/transactions/payees";
import { CATEGORY_ICONS } from "../categories/icons";
import { SIDES } from "../investments/columns";
import { ELSEWHERE } from "../transfers/columns";
import { accountOf, receivedIn, sentIn } from "../transfers/rows";

// What a record's own fields don't say, such as the names of the accounts it's about.
export interface Context {
  records: Records;
  book: CategoryBook;
  people: Member[];
  home: Currency;
}

interface Field<R, V> {
  label: string | ((record: R) => string);
  // Empty if there's nothing in it.
  text: (value: V, record: R, context: Context) => string;
}
type FieldsOf<K extends Kind> = {
  [F in keyof RecordTypes[K]]?: Field<RecordTypes[K], RecordTypes[K][F]>;
};

const plain = (text: string) => text;
const date = (value: string | null) => (value ? fmtDate(value) : "");
const iconLabel = (icon: string) => CATEGORY_ICONS.find(([name]) => name === icon)?.[1] ?? icon;
const yesNo = (value: boolean) => (value ? "Yes" : "No");

function owner(userId: string | null, _: unknown, { people }: Context) {
  if (!userId) return "Joint";
  return people.find((person) => person.userId === userId)?.name ?? "Former member";
}
const accountName = (id: string, { records }: Context) =>
  records.account.get(id)?.name ?? "a deleted account";
const accountOrNone = (none: string) => (id: string | null, _: unknown, context: Context) =>
  id ? accountName(id, context) : none;
const categoryName = (id: string | null, _: unknown, { book }: Context) =>
  id ? book.pathOf(id) || "a deleted category" : "";
const currencyOf = (accountId: string, { records, home }: Context) =>
  records.account.get(accountId)?.currency ?? home;
const inHome = (cents: number | null, _: unknown, { home }: Context) =>
  cents === null ? "" : money(cents, home);

// Labels are the ones on the record's form or sheet, and lines are listed in this order. Those left
// out, such as a category's place in the list, don't show.
const FIELDS: { [K in Kind]?: FieldsOf<K> } = {
  transaction: {
    date: { label: "Date", text: date },
    type: { label: "Type", text: (type) => TYPES[type] },
    amount: {
      label: "Amount",
      text: (cents, { accountId }, context) =>
        cents === null ? "" : money(cents, currencyOf(accountId, context)),
    },
    payee: { label: "Paid to / from", text: plain },
    categoryId: { label: "Category", text: categoryName },
    accountId: { label: "Account", text: (id, _, context) => accountName(id, context) },
    description: { label: "Description", text: plain },
    reimbursable: {
      label: "Reimbursable",
      text: (cents, { accountId }, context) =>
        cents ? money(cents, currencyOf(accountId, context)) : "",
    },
  },
  transfer: {
    date: { label: "Sent", text: date },
    receivedOn: { label: "Received", text: date },
    fromId: { label: "From", text: accountOrNone(ELSEWHERE) },
    toId: { label: "To", text: accountOrNone(ELSEWHERE) },
    sent: {
      label: "Amount sent",
      text: (cents, transfer, context) =>
        cents === null ? "" : money(cents, sentIn(sidesOf(transfer, context), context.home)),
    },
    received: {
      label: "Amount received",
      text: (cents, transfer, context) =>
        cents === null ? "" : money(cents, receivedIn(sidesOf(transfer, context), context.home)),
    },
    description: { label: "Description", text: plain },
  },
  trade: {
    date: { label: "Date", text: date },
    side: { label: "Type", text: (side) => SIDES[side] },
    accountId: { label: "Account", text: (id, _, context) => accountName(id, context) },
    symbol: { label: "Symbol", text: plain },
    exchange: { label: "Exchange", text: plain },
    shares: { label: "Shares", text: (shares) => (shares === null ? "" : sharesText(shares)) },
    price: {
      label: "Share price",
      text: (price, { accountId }, context) =>
        price === null ? "" : priceText(price, currencyOf(accountId, context)),
    },
    fee: {
      label: "Fee",
      text: (cents, { accountId }, context) =>
        cents ? money(cents, currencyOf(accountId, context)) : "",
    },
    description: { label: "Description", text: plain },
  },
  account: {
    name: { label: "Account name", text: plain },
    type: { label: "Type", text: (type) => ACCOUNT_TYPES[type].label },
    institution: { label: "Institution", text: plain },
    ownerId: { label: "Owner", text: owner },
    last4: { label: "Last 4 digits", text: plain },
    startOn: { label: "Date added", text: date },
    currency: { label: "Currency", text: plain },
    startBalance: {
      label: (account) => (isOwed(groupOf(account)) ? "Owed at start" : "Starting balance"),
      text: (cents, { currency }) => money(cents, currency),
    },
    creditLimit: {
      label: "Credit limit",
      text: (cents, { currency }) => (cents === null ? "" : money(cents, currency)),
    },
    interestRate: {
      label: "Interest rate",
      text: (rate) => (rate === null ? "" : `${percentText(rate)}%`),
    },
    disabledOn: { label: "Disabled", text: date },
  },
  category: {
    name: { label: "Name", text: plain },
    type: { label: "Used for", text: (type) => (type === "income" ? "Income" : "Expenses") },
    parentId: { label: "Category", text: categoryName },
    icon: { label: "Icon", text: (icon) => iconLabel(icon) },
    hidden: { label: "Hidden", text: yesNo },
  },
  asset: {
    name: { label: "Name", text: plain },
    type: { label: "Type", text: (type) => ASSET_TYPES[type].label },
    ownerId: { label: "Owner", text: owner },
    purchasePrice: { label: "Purchase price", text: inHome },
    purchasedOn: { label: "Purchase date", text: date },
    loanId: { label: "Linked loan", text: accountOrNone("") },
    soldPrice: { label: "Sale price", text: inHome },
    soldOn: { label: "Sale date", text: date },
    notes: { label: "Notes", text: plain },
  },
};

function sidesOf({ fromId, toId }: RecordTypes["transfer"], { records: { account } }: Context) {
  return {
    from: accountOf(account, fromId),
    to: accountOf(account, toId),
  };
}

export interface Difference {
  field: string;
  label: string;
  from: string;
  to: string;
}

export function differencesOf<K extends Kind>(
  kind: K,
  before: RecordTypes[K],
  after: RecordTypes[K],
  context: Context,
): Difference[] {
  const fields: FieldsOf<K> = FIELDS[kind] ?? {};
  return (Object.keys(fields) as (keyof RecordTypes[K])[]).flatMap((name) => {
    const field = fields[name];
    if (!field || before[name] === after[name]) return [];
    return {
      field: name as string,
      label: typeof field.label === "string" ? field.label : field.label(after),
      from: field.text(before[name], before, context),
      to: field.text(after[name], after, context),
    };
  });
}
