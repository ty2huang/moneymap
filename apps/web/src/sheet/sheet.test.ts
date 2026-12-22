import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { arrange, comparerOf } from "./arrange";
import { parseCells } from "./clipboard";
import { matchesFilter } from "./filters";
import { chooseMonths, includesMonth, startMonths } from "./months";
import { leftText } from "./undoText";

describe("pasted cells", () => {
  test("tabs and lines make the cells", () => {
    expect(parseCells("a\tb\r\nc\t\r\n")).toEqual([
      ["a", "b"],
      ["c", ""],
    ]);
  });
  test("a quoted cell can have quotes, tabs and line breaks in it", () => {
    expect(parseCells('"say ""hi""\tthere\nyou"\tb')).toEqual([['say "hi"\tthere you', "b"]]);
  });
});

describe("the order of rows", () => {
  const row = (id: string, date: string) => ({ id, date });
  const rows = [row("a", "2026-01-01"), row("b", "2026-01-03"), row("c", "2026-01-05")];
  const compare = comparerOf<(typeof rows)[number]>((r) => r.date, "asc", true);
  const rules = { fits: () => true, compare, added: [] };
  const view = {};
  const first = arrange(null, rows, view, rules);

  test("stays put when a row changes", () => {
    const changed = [row("a", "2026-01-09"), ...rows.slice(1)];
    expect(arrange(first, changed, view, rules).ids).toEqual(["a", "b", "c"]);
    expect(arrange(first, changed, {}, rules).ids).toEqual(["b", "c", "a"]);
  });
  test("someone else’s new row goes where it’s sorted, and your own goes last", () => {
    const more = [...rows, row("d", "2026-01-02"), row("e", "2026-01-02")];
    expect(arrange(first, more, view, { ...rules, added: ["e"] }).ids).toEqual([
      ...["a", "d", "b", "c"],
      "e",
    ]);
  });
  test("a new row the filters hide isn’t shown, unless you added it", () => {
    const more = [...rows, row("d", "2026-01-02"), row("e", "2026-01-02")];
    const next = arrange(first, more, view, { fits: () => false, compare, added: ["e"] });
    expect(next.ids).toEqual(["a", "b", "c", "e"]);
  });
  test("deleted rows go", () => {
    expect(arrange(first, rows.slice(1), view, rules).ids).toEqual(["b", "c"]);
  });
  test("blanks sort last either way", () => {
    const list = [
      { ...row("x", "2026-01-01"), n: null },
      { ...row("y", "2026-01-02"), n: 1 },
      { ...row("z", "2026-01-03"), n: 2 },
    ];
    const order = (dir: "asc" | "desc") =>
      [...list].sort(comparerOf((r) => r.n, dir, false)).map((r) => r.id);
    expect(order("asc")).toEqual(["y", "z", "x"]);
    expect(order("desc")).toEqual(["z", "y", "x"]);
  });
});

describe("filters", () => {
  test("amounts ignore the sign unless one is typed", () => {
    const spec = { cents: (cents: number) => cents };
    expect(matchesFilter(spec, { min: "100", max: "200" }, -15000)).toBe(true);
    expect(matchesFilter(spec, { min: "-200", max: "-100" }, 15000)).toBe(false);
  });

  describe("months", () => {
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date("2026-12-22T17:00:00Z") });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    test("a choice up to now keeps going as time passes", () => {
      const chosen = chooseMonths(["2026-11", "2026-12"]);
      vi.setSystemTime(new Date("2027-01-15T17:00:00Z"));
      expect(includesMonth(chosen, "2027-01")).toBe(true);
      expect(includesMonth(chosen, "2027-02")).toBe(false);
      expect(includesMonth(chosen, "2026-10")).toBe(false);
    });
    test("the household’s start date leaves out what’s before it", () => {
      const dates = ["2025-06-01", "2026-12-01"];
      const start = startMonths("this-year", dates) ?? [];
      expect(includesMonth(start, "2025-12")).toBe(false);
      expect(includesMonth(start, "2026-01")).toBe(true);
      expect(startMonths("2024", dates)).toBeNull();
    });
  });
});

test("says what undo left alone, and why", () => {
  const nameOf = (id: string | undefined) => (id === "me" ? "you" : "Sam");
  expect(leftText([{ what: "cell", by: "sam" }], nameOf)).toBe(
    "1 cell that Sam has changed since.",
  );
  expect(
    leftText(
      [
        { what: "row", by: "me", gone: true },
        { what: "cell", reason: "No." },
        { what: "cell", reason: "No." },
      ],
      nameOf,
    ),
  ).toBe("1 row that you have deleted since and 2 cells that no longer fit. No.");
});
