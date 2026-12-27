import { flowsIn } from "../reports/flows";
import { makePivot, type PivotRow } from "../reports/pivot";

// The same amounts as Income & expenses has for that month, so without the categories hidden there.
export function flowsOfMonth(
  sections: readonly PivotRow[],
  hidden: readonly string[],
  month: string,
): { cameIn: number; wentOut: number; net: number } {
  const months = [month];
  const pivot = makePivot(sections, { months, hiddenIds: new Set(hidden) }, "");
  const { cameIn, wentOut } = flowsIn(pivot, { id: month, label: "", months });
  return { cameIn, wentOut, net: cameIn - wentOut };
}
