import { expect, test } from "vitest";
import type { PivotRow } from "../reports/pivot";
import { flowsOfMonth } from "./month";

const row = (id: string, level: PivotRow["level"], amounts: Record<string, number>): PivotRow => ({
  id,
  label: id,
  level,
  cells: new Map(Object.entries(amounts)),
  rows: [],
  drill: null,
});
const section = (id: string, rows: PivotRow[], amounts: Record<string, number>): PivotRow => ({
  ...row(id, "section", amounts),
  rows,
});
const sections = [
  section("income", [row("pay", "category", { "2026-11": 900, "2026-12": 800 })], {
    "2026-11": 900,
    "2026-12": 800,
  }),
  section(
    "expense",
    [row("food", "category", { "2026-12": 300 }), row("travel", "category", { "2026-12": 50 })],
    { "2026-12": 350 },
  ),
  section("accounts", [row("loanInterest", "category", { "2026-12": 20 })], { "2026-12": 20 }),
];

test("adds up what came in and went out in one month", () => {
  expect(flowsOfMonth(sections, [], "2026-12")).toEqual({ cameIn: 800, wentOut: 370, net: 430 });
  expect(flowsOfMonth(sections, [], "2027-01")).toEqual({ cameIn: 0, wentOut: 0, net: 0 });
});

test("leaves out categories that are hidden in the report", () => {
  expect(flowsOfMonth(sections, ["travel"], "2026-12")).toMatchObject({ wentOut: 320, net: 480 });
});
