import type { Totals } from "./reports";

export const assetsOf = ({ assets }: Totals) => assets.reduce((sum, { value }) => sum + value, 0);
export const ownedOf = (t: Totals) => t.cash + t.investments + assetsOf(t);
export const owedOf = (t: Totals) => t.creditCards + t.loans;
