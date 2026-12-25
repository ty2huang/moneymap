import type { AssetType } from "./model";
import type { Totals } from "./reports";

export const assetsOf = ({ assets }: Totals) => assets.reduce((sum, { value }) => sum + value, 0);
export const ownedOf = (t: Totals) => t.cash + t.investments + assetsOf(t);
export const owedOf = (t: Totals) => t.creditCards + t.loans;

const assetsIn =
  (...types: AssetType[]) =>
  ({ assets }: Totals) =>
    assets.reduce((sum, { type, value }) => sum + (types.includes(type) ? value : 0), 0);

export interface Part {
  label: string;
  // For phones.
  short: string;
  of: (totals: Totals) => number;
  // The number of its color in charts.
  series: number;
}

export const OWNED: Part[] = [
  { label: "Cash & deposits", short: "Cash", of: (t) => t.cash, series: 1 },
  {
    label: "Investments",
    short: "Investments",
    of: (t) => t.investments,
    series: 2,
  },
  {
    label: "Real estate",
    short: "Real estate",
    of: assetsIn("realEstate"),
    series: 3,
  },
  { label: "Vehicles", short: "Vehicles", of: assetsIn("vehicle"), series: 4 },
  {
    label: "Valuables & other",
    short: "Valuables",
    of: assetsIn("valuables", "business", "other"),
    series: 5,
  },
];
export const OWED: Part[] = [
  {
    label: "Credit cards",
    short: "Credit cards",
    of: (t) => t.creditCards,
    series: 7,
  },
  {
    label: "Loans & lines of credit",
    short: "Loans",
    of: (t) => t.loans,
    series: 8,
  },
];
