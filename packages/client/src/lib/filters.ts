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

// For opening a list from an amount in a report, with only the rows that count in it.
export type ReportFilters<R> = Readonly<
  Record<
    string,
    {
      // What comes before an account's name, such as "Fee paid from".
      label: string;
      // Whose amounts the row counts in.
      accountsOf: (row: R) => string[];
    }
  >
>;
