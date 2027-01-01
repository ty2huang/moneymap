import type { SheetName } from "@moneymap/client/data/history";
import type { RecordSpot } from "@moneymap/client/data/presence";
import type { FilterItem } from "@moneymap/client/lib/filters";
import type { Currency } from "@moneymap/client/lib/money";
import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";

export interface SheetRow {
  id: string;
  date: string;
  isNew?: boolean;
}

export type Parsed<P> = { patch: P } | { error: string };

export interface Option<P> {
  label: string;
  // Missing if choosing it is the same as typing its label. That's worked out when it's chosen, and not when the editor
  // opens, so it's for a patch that depends on other records.
  patch?: P;
  group?: string | undefined;
  meta?: string | undefined;
  // Typing any of this finds it too.
  also?: string | undefined;
  icon?: IconName | undefined;
  isCurrent?: boolean;
  isSearchOnly?: boolean;
}

export interface FilterSpec<R> {
  text?: (row: R) => string;
  // Signs are ignored unless one is typed, so 100 to 200 also finds −150.
  cents?: (row: R) => number | null;
  item?: (row: R) => FilterItem | null;
  // Instead of the item's key, for rows that several keys fit.
  keysOf?: (row: R) => string[];
  compare?: (a: FilterItem, b: FilterItem) => number;
  // For an item that no row has any more.
  nameOf?: (key: string) => string;
  date?: (row: R) => string;
}

export interface NamedFilter<R> {
  key: string;
  label: string;
  filter?: FilterSpec<R>;
}

export interface ParseContext {
  // Whether any value pasted into this column has a sign.
  signed: boolean;
  // The columns of the same paste, also where it has nothing for this row.
  covered: readonly string[];
  // The ones it has a value for in this row.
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
  // Used instead of text for editing and filling.
  editText?: (row: R) => string;
  parse: (text: string, row: R, context: ParseContext) => Parsed<P>;
  // Null if the cell can't be empty. Then required says why.
  clear: (row: R, context: ParseContext) => P | null;
  required?: string;
  options?: (row: R) => Option<P>[];
  // Finds more options for what someone has typed so far, to list after those. If it fails, there just aren't any more.
  search?: (text: string, row: R) => Promise<Option<P>[]>;
  // Any text is allowed, and the options are only suggestions.
  isFree?: boolean;
  none?: string;
  isDate?: boolean;
  // Typed names must match exactly. A failed account lookup invalidates the whole pasted row.
  isAccount?: boolean;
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
  // Those that other pages can open the sheet with but that have no column.
  hiddenFilters?: NamedFilter<R>[];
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
  sheet: SheetName;
  accountColumn: string;
  // Has to return the same object until something changes, because the sheet compares it to know
  // when to redraw.
  read: () => SheetData<R, P>;
  subscribe: (onChange: () => void) => () => void;
  accountOf: (row: R) => string;
  searchIn: (row: R) => string[];
  copyOf: (row: R) => P;
  edit: (changes: Change<R, P>[]) => Edited;
  remove: (rows: R[]) => void;
  open: (row: R, key: string, typed: string | undefined) => boolean;
  // Shows the others in the household what's selected here. Null is nothing.
  look: (spot: RecordSpot | null) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}
