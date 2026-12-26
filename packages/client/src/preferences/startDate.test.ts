import { describe, expect, test, vi } from "vitest";
import type { HouseholdSettings } from "../data/model";
import { kindOf, skipsWith, startMonthsIn, startOf, startYears } from "./startDate";

const months = ["2025-11", "2025-12", "2026-01"];

test("tells the kinds of start dates apart", () => {
  expect([null, "this-year", "last-12", "2025", "2025-06"].map(kindOf)).toEqual([
    "all",
    "this-year",
    "last-12",
    "year",
    "month",
  ]);
});

describe("another kind of start date", () => {
  test("stays near the one before", () => {
    expect(startOf("year", "2025-12", months)).toBe("2025");
    expect(startOf("month", "2025", months)).toBe("2025-11");
    expect(startOf("month", "2026", months)).toBe("2026-01");
    expect(startOf("all", "2026", months)).toBeNull();
    expect(startOf("last-12", null, months)).toBe("last-12");
  });

  test("is this month when that's after all records", () => {
    vi.useFakeTimers({ now: new Date("2026-03-15T12:00:00Z") });
    expect(startOf("month", "2027", months)).toBe("2026-03");
    vi.useRealTimers();
  });
});

test("lists years and months from the latest, with the chosen one", () => {
  expect(startYears(months, null)).toEqual(["2026", "2025"]);
  expect(startYears(months, "last-12")).toEqual(["2026", "2025"]);
  expect(startYears(months, "2023-05")).toEqual(["2026", "2025", "2023"]);
  expect(startMonthsIn("2025", months, "2025-03")).toEqual(["2025-12", "2025-11", "2025-03"]);
});

test("applies to a page or leaves it out", () => {
  const settings = { startSkips: ["netWorth"] } as Partial<HouseholdSettings> as HouseholdSettings;
  expect(skipsWith(settings, "netWorth", true)).toEqual([]);
  expect(skipsWith(settings, "transfers", false)).toEqual(["netWorth", "transfers"]);
});
