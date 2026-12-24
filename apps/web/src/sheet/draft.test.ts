import { describe, expect, test } from "vitest";
import { calendarKey, openCalendar, pickDate, zoomOut } from "../ui/calendarState";
import { activeOption, listedOptions, moveOption, openDraft, readDraft, typeText } from "./draft";
import type { Column, SheetRow } from "./types";

interface Row extends SheetRow {
  fruit: string;
}
const FRUITS = ["Apple", "Grape", "Ripe pear", "Pear"];
const column: Column<Row, { fruit: string }> = {
  key: "fruit",
  label: "Fruit",
  width: 100,
  render: (row) => row.fruit,
  text: (row) => row.fruit,
  parse: (text) => ({ error: `No ${text}` }),
  clear: () => null,
  required: "Pick one.",
  options: (row) =>
    FRUITS.map((fruit) => ({ label: fruit, patch: { fruit }, isCurrent: fruit === row.fruit })),
  sortBy: (row) => row.fruit,
};
const row: Row = { id: "1", date: "2026-01-01", fruit: "Grape" };

describe("editing a cell", () => {
  const opened = openDraft(column, row, undefined);
  test("starts on the current option and changes nothing until it’s touched", () => {
    expect(activeOption(column, opened, listedOptions(column, opened))).toBe(1);
    expect(readDraft(column, row, opened)).toEqual({ patch: null });
  });
  test("typing lists the best match first and takes it", () => {
    const typed = typeText(opened, "pe");
    expect(listedOptions(column, typed).map((x) => x.label)).toEqual([
      "Pear",
      "Ripe pear",
      "Grape",
    ]);
    expect(readDraft(column, row, typed)).toEqual({ patch: { fruit: "Pear" } });
  });
  test("lists what a search found after its own", () => {
    const found = [{ label: "Persimmon", patch: { fruit: "Persimmon" } }];
    const typed = { ...typeText(opened, "gra"), found };
    expect(listedOptions(column, typed).map((x) => x.label)).toEqual(["Grape", "Persimmon"]);
    expect(typeText(typed, "pers").found).toEqual(found);
    expect(typeText(typed, "grap").found).toEqual([]);
    expect(typeText(typed, "").found).toEqual([]);
  });
  test("lists exactly what was typed first, even if a search found it", () => {
    const found = [
      { label: "Peach", patch: { fruit: "Peach" } },
      { label: "PE", patch: { fruit: "PE" } },
    ];
    const listed = listedOptions(column, { ...typeText(opened, "pe"), found });
    expect(listed.map((x) => x.label)).toEqual(["PE", "Pear", "Ripe pear", "Grape", "Peach"]);
  });
  test("the arrow keys go around the list", () => {
    const last = moveOption(column, moveOption(column, opened, -1), -1);
    expect(readDraft(column, row, last)).toEqual({ patch: { fruit: "Pear" } });
  });
  test("says why text or an empty cell can’t be used", () => {
    expect(readDraft(column, row, typeText(opened, "xyz"))).toEqual({ error: "No xyz" });
    expect(readDraft(column, row, typeText(opened, ""))).toEqual({ error: "Pick one." });
    expect(readDraft(column, { ...row, isNew: true }, typeText(opened, ""))).toEqual({
      patch: null,
    });
  });
});

describe("the calendar", () => {
  const opened = openCalendar("2026-01-31");
  test("Enter is left to the cell until the arrow keys have moved", () => {
    expect(calendarKey(opened, "Enter")).toBeNull();
    const moved = calendarKey(opened, "PageDown");
    expect(moved).toMatchObject({ state: { at: "2026-02-28", hasMoved: true } });
    if (!moved || moved === "closed" || !("state" in moved)) throw new Error("It didn’t move");
    expect(calendarKey(moved.state, "Enter")).toEqual({ chosen: "2026-02-28" });
  });
  test("goes out to the years and back in to a day", () => {
    const years = zoomOut(zoomOut(opened));
    expect(years.view).toBe("years");
    expect(pickDate(years, "2020-01-31")).toMatchObject({
      state: { view: "months", at: "2020-01-31" },
    });
  });
  test("other keys go to the cell", () => {
    expect(calendarKey(opened, "5")).toBeNull();
    expect(calendarKey(opened, "Escape")).toBe("closed");
  });
});
