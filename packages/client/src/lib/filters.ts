import type { Months } from "./months";

// How a list is filtered, by the key of the column or filter.
export type Filters = Readonly<Record<string, ColumnFilter>>;

export interface ColumnFilter {
  q?: string;
  min?: string;
  max?: string;
  keys?: readonly string[];
  months?: Months;
}

export interface FilterItem {
  key: string;
  label: string;
  group?: string | undefined;
}

// The key of the item for rows that have nothing there.
export const BLANK = "";
