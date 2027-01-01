import type { Currency } from "../lib/money";

export type Flow = "income" | "expense";

export interface Transaction {
  id: string;
  date: string;
  type: Flow;
  accountId: string;
  // Cents in the account's currency, never negative. The type says which way the money went.
  amount: number | null;
  payee: string;
  // The subcategory if there is one, otherwise the category.
  categoryId: string | null;
  description: string;
  reimbursable: number;
}

export interface Reimbursement {
  id: string;
  expenseId: string;
  depositId: string;
  amount: number;
}

export type AccountType =
  | "chequing"
  | "savings"
  | "cash"
  | "tfsa"
  | "rrsp"
  | "fhsa"
  | "nonRegistered"
  | "creditCard"
  | "mortgage"
  | "lineOfCredit"
  | "autoLoan"
  | "studentLoan"
  | "personalLoan";

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: Currency;
  institution: string;
  // Four digits, or empty.
  last4: string;
  // Null is joint.
  ownerId: string | null;
  startOn: string;
  // Cents at the start of startOn. On cards and loans, what was owed.
  startBalance: number;
  // Cents, on credit cards only.
  creditLimit: number | null;
  // Thousandths of a percent, on cards and loans only: 4.89% is 4890.
  interestRate: number | null;
  // Null is active.
  disabledOn: string | null;
}

export interface Category {
  id: string;
  type: Flow;
  parentId: string | null;
  name: string;
  icon: string;
  builtin: boolean;
  defaultPosition: number;
  customPosition: number | null;
  hidden: boolean;
}

export interface Transfer {
  id: string;
  // The day it was sent.
  date: string;
  receivedOn: string;
  // Null is somewhere that isn't in MoneyMap.
  fromId: string | null;
  toId: string | null;
  // Cents in the from account's currency.
  sent: number | null;
  // Cents in the to account's currency. Null is the same as sent or, between two currencies, not
  // known. What's missing of it is a fee or, on a loan payment, interest.
  received: number | null;
  description: string;
}

export type Side = "buy" | "sell";

export interface Trade {
  id: string;
  date: string;
  side: Side;
  accountId: string;
  symbol: string;
  exchange: string;
  // Hundred-millionths, never negative.
  shares: number | null;
  // Hundred-millionths of the account's currency, for one share. Zero is a split.
  price: number | null;
  // Cents.
  fee: number;
  description: string;
}

// What one share was worth at the end of a day.
export interface SharePrice {
  id: string;
  symbol: string;
  exchange: string;
  currency: Currency;
  date: string;
  // Hundred-millionths.
  price: number;
}

export type AssetType = "realEstate" | "vehicle" | "valuables" | "business" | "other";

// Amounts are cents in the household's currency.
export interface Asset {
  id: string;
  name: string;
  type: AssetType;
  // Null is joint.
  ownerId: string | null;
  purchasedOn: string | null;
  purchasePrice: number | null;
  // The loan on it.
  loanId: string | null;
  soldOn: string | null;
  soldPrice: number | null;
  notes: string;
}

export type ValuationMethod =
  "estimate" | "appraisal" | "propertyAssessment" | "marketComparison" | "purchasePrice";

export interface AssetValue {
  id: string;
  assetId: string;
  date: string;
  value: number;
  method: ValuationMethod;
}

export type Plan = "tfsa" | "rrsp" | "fhsa";

// The contribution room someone had at the start of a day. Amounts are cents in CAD.
export interface RoomEntry {
  id: string;
  plan: Plan;
  userId: string;
  asOf: string;
  amount: number;
  // On an FHSA only.
  lifetimeLeft: number | null;
}

export type DatedPage =
  "transactions" | "transfers" | "investments" | "incomeExpenses" | "netWorth";
export type Page =
  | DatedPage
  | "overview"
  | "accounts"
  | "holdings"
  | "assets"
  | "contributionLimits"
  | "categories"
  | "household"
  | "preferences"
  | "homeServer";

export interface HouseholdSettings {
  id: string;
  currency: Currency;
  // "2026", "2026-05", "this-year" or "last-12". Null means all dates.
  startFrom: string | null;
  // Pages that ignore startFrom and open with all dates.
  startSkips: DatedPage[];
  categorySuggestion: CategorySuggestion;
}

// Which category a transaction gets, out of those that the same payee had before.
export type CategorySuggestion = "most-recent" | "most-common";

export type CategorySort = "default" | "name" | "custom";

export type SetupStep =
  "categories" | "accounts" | "transactions" | "transfers" | "investments" | "invite";

export interface MemberSettings {
  id: string;
  categorySort: CategorySort | null;
  // Left out of the income and expenses report.
  reportHiddenIds: string[];
  // That they marked as done themselves.
  setupStepsDone: SetupStep[];
}

export interface RecordTypes {
  transaction: Transaction;
  reimbursement: Reimbursement;
  transfer: Transfer;
  trade: Trade;
  sharePrice: SharePrice;
  asset: Asset;
  assetValue: AssetValue;
  roomEntry: RoomEntry;
  account: Account;
  category: Category;
  householdSettings: HouseholdSettings;
  memberSettings: MemberSettings;
}
export type Kind = keyof RecordTypes;
export const KINDS: readonly Kind[] = [
  "transaction",
  "reimbursement",
  "transfer",
  "trade",
  "sharePrice",
  "asset",
  "assetValue",
  "roomEntry",
  "account",
  "category",
  "householdSettings",
  "memberSettings",
];

// Treated as immutable: a change makes a new map for its kind.
export type Records = { readonly [K in Kind]: ReadonlyMap<string, RecordTypes[K]> };

export function noRecords(): Records {
  return {
    transaction: new Map(),
    reimbursement: new Map(),
    transfer: new Map(),
    trade: new Map(),
    sharePrice: new Map(),
    asset: new Map(),
    assetValue: new Map(),
    roomEntry: new Map(),
    account: new Map(),
    category: new Map(),
    householdSettings: new Map(),
    memberSettings: new Map(),
  };
}

export type Patch<K extends Kind = Kind> = Partial<Omit<RecordTypes[K], "id">>;

export type Edit = {
  [K in Kind]:
    | { op: "create"; kind: K; id: string; record: RecordTypes[K] }
    | { op: "update"; kind: K; id: string; patch: Patch<K>; expected?: Patch<K> }
    | { op: "delete"; kind: K; id: string; expected?: RecordTypes[K] };
}[Kind];

export type SavedRecord = {
  [K in Kind]: { kind: K; id: string; record: RecordTypes[K] };
}[Kind];
export type SavedChange = SavedRecord & { op: "create" | "update" | "delete" };

export interface ChangeSet {
  seq: number;
  commitId: string;
  userId: string;
  changes: SavedChange[];
}

export type Role = "viewer" | "editor" | "owner";
export interface Member {
  userId: string;
  name: string;
  role: Role;
  // Old records can still be theirs.
  hasLeft?: boolean;
}
