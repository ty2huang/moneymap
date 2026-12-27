import type { Page } from "../data/model";
import type { Totals } from "../data/reports";
import { assetsOf } from "../data/totals";

export interface OverviewPart {
  label: string;
  of: (totals: Totals) => number;
  // The number of its color in charts.
  series: number;
  // The one with more about it.
  page: Extract<Page, "accounts" | "holdings" | "assets">;
}

export const OWN_PARTS: readonly OverviewPart[] = [
  { label: "Cash & deposits", of: (t) => t.cash, series: 1, page: "accounts" },
  { label: "Investments", of: (t) => t.investments, series: 2, page: "holdings" },
  { label: "Assets", of: assetsOf, series: 3, page: "assets" },
];
export const OWE_PARTS: readonly OverviewPart[] = [
  { label: "Credit cards", of: (t) => t.creditCards, series: 7, page: "accounts" },
  { label: "Loans & lines of credit", of: (t) => t.loans, series: 8, page: "accounts" },
];
