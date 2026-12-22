import type { ReactNode } from "react";
import type { Currency } from "../lib/money";
import type { IconName } from "../ui/Icon";
import type { Months } from "./months";

export interface SheetRow {
  id: string;
  date: string;
  isNew?: boolean;
}

export type Parsed<P> = { patch: P } | { error: string };

export interface Option<P> {
  label: string;
  patch: P;
  group?: string | undefined;
  meta?: string | undefined;
  icon?: IconName | undefined;
  isCurrent?: boolean;
  isSearchOnly?: boolean;
}

export interface FilterItem {
  key: string;
  label: string;
  group?: string | undefined;
}

export interface FilterSpec<R> {
  text?: (row: R) => string;
  cents?: (row: R) => number | null;
  item?: (row: R) => FilterItem | null;
  compare?: (a: FilterItem, b: FilterItem) => number;
  nameOf?: (key: string) => string;
  date?: (row: R) => string;
}

export interface ColumnFilter {
  q?: string;
  min?: string;
  max?: string;
  keys?: readonly string[];
  months?: Months;
}

export interface ParseContext {
  signed: boolean;
  given: readonly string[];
}

export interface Column<R, P> {
  key: string;
  label: string;
  width: number;
  isFlexible?: boolean;
  isNumeric?: boolean;
  help?: ReactNode;
  render: (row: R) => ReactNode;
  text: (row: R) => string;
  editText?: (row: R) => string;
  parse: (text: string, row: R, context: ParseContext) => Parsed<P>;
  clear: (row: R) => P | null;
  required?: string;
  options?: (row: R) => Option<P>[];
  isFree?: boolean;
  none?: string;
  isDate?: boolean;
  cents?: (row: R) => { cents: number; currency: Currency } | null;
  filter?: FilterSpec<R>;
  sortBy: (row: R) => string | number | null;
  isHighFirst?: boolean;
}

export interface Change<R, P> {
  row: R;
  patch: P;
}

export interface Sort {
  key: string;
  dir: "asc" | "desc";
}

export interface SheetData<R, P> {
  columns: Column<R, P>[];
  rows: readonly R[];
  canEdit: boolean;
  startFrom: string | null;
  accountIds: string[];
  makeBlank: (date: string, accountId: string) => R;
}

export interface Edited {
  added: string[];
  errors: string[];
}

export interface SheetSource<R, P> {
  noun: string;
  accountColumn: string;
  read: () => SheetData<R, P>;
  subscribe: (onChange: () => void) => () => void;
  accountOf: (row: R) => string;
  searchIn: (row: R) => string[];
  copyOf: (row: R) => P;
  edit: (changes: Change<R, P>[]) => Edited;
  remove: (rows: R[]) => void;
  open: (row: R, key: string, typed: string | undefined) => boolean;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}
