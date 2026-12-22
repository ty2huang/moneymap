/* What a spreadsheet page tells the sheet about its columns. The sheet itself doesn't know what the rows mean. */
import type { ReactNode } from "react";
import type { Currency } from "../lib/money";
import type { IconName } from "../ui/Icon";
import type { Months } from "./months";

export interface SheetRow {
  id: string;
  date: string;
  /** The blank line where new rows start. */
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
  /** Only listed once something is typed. */
  isSearchOnly?: boolean;
}

export interface FilterItem {
  key: string;
  label: string;
  group?: string | undefined;
}

/** What a column can be filtered by. Any of these. */
export interface FilterSpec<R> {
  /** Every word typed has to appear. */
  text?: (row: R) => string;
  /** A range of amounts. Signs are ignored unless one is typed, so 100 to 200 finds −150 too. */
  cents?: (row: R) => number | null;
  /** A checklist. Null if the cell is blank. */
  item?: (row: R) => FilterItem | null;
  /** The order of the checklist, if it isn't alphabetical. */
  compare?: (a: FilterItem, b: FilterItem) => number;
  /** An item's name when no row has it any more. */
  nameOf?: (key: string) => string;
  /** A range of months or years, for dates. */
  date?: (row: R) => string;
}

/** What's chosen in one column: only the parts in use. */
export interface ColumnFilter {
  q?: string;
  min?: string;
  max?: string;
  keys?: readonly string[];
  months?: Months;
}

export interface ParseContext {
  /** Whether any value pasted into this column has a sign. */
  signed: boolean;
  /** The columns this row got a value for in the same paste. */
  given: readonly string[];
}

export interface Column<R, P> {
  key: string;
  label: string;
  width: number;
  /** Takes the room that's left. */
  isFlexible?: boolean;
  isNumeric?: boolean;
  help?: ReactNode;
  render: (row: R) => ReactNode;
  /** Its plain text, for copying. editText is used for editing and filling, if it's different. */
  text: (row: R) => string;
  editText?: (row: R) => string;
  parse: (text: string, row: R, context: ParseContext) => Parsed<P>;
  /** Null if it can't be empty. Then required says why. */
  clear: (row: R) => P | null;
  required?: string;
  options?: (row: R) => Option<P>[];
  /** The options are only suggestions: any text is allowed. */
  isFree?: boolean;
  /** Shown when there are no options. */
  none?: string;
  isDate?: boolean;
  /** For the sum of what's selected. */
  cents?: (row: R) => { cents: number; currency: Currency } | null;
  filter?: FilterSpec<R>;
  sortBy: (row: R) => string | number | null;
  /** The first click on its heading sorts from high to low. */
  isHighFirst?: boolean;
}

export interface Change<R, P> {
  row: R;
  patch: P;
}

export interface Selection<R, P> {
  /** Without the blank line. */
  rows: R[];
  columns: Column<R, P>[];
  isWhole: boolean;
  cells: number;
}

export interface Sort {
  key: string;
  dir: "asc" | "desc";
}
