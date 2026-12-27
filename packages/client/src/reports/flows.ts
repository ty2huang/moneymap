import { amountIn, type Period, type Pivot, type PivotRow } from "./pivot";

export const spentIn = (pivot: Pivot) => pivot.sections.filter(({ id }) => id !== "income");

export function flowsIn(pivot: Pivot, period: Period): { cameIn: number; wentOut: number } {
  const sum = (rows: readonly PivotRow[]) =>
    rows.reduce((all, row) => all + (amountIn(row, period) ?? 0), 0);
  return {
    cameIn: sum(pivot.sections.filter(({ id }) => id === "income")),
    wentOut: sum(spentIn(pivot)),
  };
}
