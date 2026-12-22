/*
 * The household's records as the app works with them: the contract's, in plain values. Cents are numbers, dates are text, and
 * something not filled in is null. codec.ts translates.
 */
import type { Currency } from "../lib/money";

export type Flow = "income" | "expense";

export interface Transaction {
  id: string;
  date: string;
  type: Flow;
  accountId: string;
  /** In the account's currency, and never negative: type says which way it went. */
  amount: number | null;
  payee: string;
  /** The subcategory if one is chosen, otherwise the category. */
  categoryId: string | null;
  description: string;
  /** The part of an expense someone will pay back. */
  reimbursable: number;
}

/** How much of a deposit pays back an expense. */
export interface Reimbursement {
  id: string;
  expenseId: string;
  depositId: string;
  amount: number;
}

export type AccountGroup = "cash" | "investment" | "credit" | "loan";

export interface Account {
  id: string;
  name: string;
  group: AccountGroup;
  currency: Currency;
  institution: string;
  last4: string;
  disabled: boolean;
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
  /** "2026", "2026-05", "this-year" or "last-12". Null means all dates. */
  startFrom: string | null;
  /** Pages that open with all dates anyway. */
  startSkips: SheetName[];
}

export type CategorySort = "default" | "name" | "custom";

export interface MemberSettings {
  id: string;
  /** Null until they choose. */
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

/** Every record there is, by kind and id. Treated as immutable: a change makes a new map for its kind. */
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

/** The kinds this app can change. */
export type EditableKind = "transaction" | "reimbursement";
export type Patch<K extends EditableKind = EditableKind> = Partial<Omit<RecordTypes[K], "id">>;

/**
 * One change to one record. expected is for undo: what the app thinks is there now. The server refuses the change if it isn't,
 * rather than overwrite someone else's.
 */
export type Edit = {
  [K in EditableKind]:
    | { op: "create"; kind: K; id: string; record: RecordTypes[K] }
    | { op: "update"; kind: K; id: string; patch: Patch<K>; expected?: Patch<K> }
    | { op: "delete"; kind: K; id: string; expected?: RecordTypes[K] };
}[EditableKind];

/** One record in a saved edit: as it is now, or as it was before a delete. */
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
}
