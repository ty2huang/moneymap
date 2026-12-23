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

export type SheetName = "transactions" | "transfers" | "investments";

export interface HouseholdSettings {
  id: string;
  currency: Currency;
  timeZone: string;
  // "2026", "2026-05", "this-year" or "last-12". Null means all dates.
  startFrom: string | null;
  // Pages that ignore startFrom and open with all dates.
  startSkips: SheetName[];
}

export type CategorySort = "default" | "name" | "custom";

export interface MemberSettings {
  id: string;
  categorySort: CategorySort | null;
}

export interface RecordTypes {
  transaction: Transaction;
  reimbursement: Reimbursement;
  account: Account;
  category: Category;
  householdSettings: HouseholdSettings;
  memberSettings: MemberSettings;
}
export type Kind = keyof RecordTypes;
export const KINDS: readonly Kind[] = [
  "transaction",
  "reimbursement",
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
    account: new Map(),
    category: new Map(),
    householdSettings: new Map(),
    memberSettings: new Map(),
  };
}

export type EditableKind =
  "transaction" | "reimbursement" | "account" | "category" | "memberSettings";
export type Patch<K extends EditableKind = EditableKind> = Partial<Omit<RecordTypes[K], "id">>;

export type Edit = {
  [K in EditableKind]:
    | { op: "create"; kind: K; id: string; record: RecordTypes[K] }
    | { op: "update"; kind: K; id: string; patch: Patch<K>; expected?: Patch<K> }
    | { op: "delete"; kind: K; id: string; expected?: RecordTypes[K] };
}[EditableKind];

export type SavedChange = {
  [K in Kind]: { op: "create" | "update" | "delete"; kind: K; id: string; record: RecordTypes[K] };
}[Kind];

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
