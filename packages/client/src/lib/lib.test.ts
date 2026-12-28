import { describe, expect, test } from "vitest";
import { ago, msUntilTomorrow, parseDate, setHouseholdClock } from "./dates";
import { compactMoney, money, parseMoney, sumText, sumTexts } from "./money";
import { TORONTO } from "./testClock";
import { uuidv7 } from "./uuid";

describe("parseDate", () => {
  test.each([
    ["2026-12-05", "2026-12-05"],
    ["Dec 5", "2026-12-05"],
    ["5 Dec 2025", "2025-12-05"],
    ["12/5", "2026-12-05"],
    ["31/1/26", "2026-01-31"],
    ["5", "2026-12-05"],
    ["yesterday", "2026-12-21"],
    ["Feb 30", null],
    ["soon", null],
  ])("%s", (text, date) => expect(parseDate(text, "2026-12-22")).toBe(date));

  test("a date far ahead without a year means last year", () => {
    expect(parseDate("Dec 28", "2026-01-03")).toBe("2025-12-28");
  });
});

test("tomorrow comes sooner on the day the clocks go forward", () => {
  setHouseholdClock(TORONTO, "America/Toronto");
  const hours = (at: string) => msUntilTomorrow(new Date(at)) / 3_600_000;
  expect(hours("2026-12-22T17:00:00Z")).toBe(12);
  expect(hours("2026-03-08T05:00:00Z")).toBe(23);
  expect(hours("2026-11-01T04:00:00Z")).toBe(25);
});

test("says how long ago", () => {
  setHouseholdClock(TORONTO, "America/Toronto");
  const now = new Date("2026-12-23T12:00:00Z");
  const minutesAgo = (minutes: number) => ago(new Date(now.getTime() - minutes * 60_000), now);
  const day = 24 * 60;
  expect([0, 5, 60, 180, day, 3 * day, 40 * day].map(minutesAgo)).toEqual([
    "just now",
    "5 min ago",
    "1 hour ago",
    "3 hours ago",
    "yesterday",
    "3 days ago",
    "on Nov 13, 2026",
  ]);
  // The clocks went back that night.
  expect(ago(new Date("2026-11-01T04:05:00Z"), new Date("2026-11-02T04:30:00Z"))).toBe(
    "24 hours ago",
  );
});

describe("money", () => {
  test("always has two decimals, and no sign on zero", () => {
    expect([-30, 5_00, 1_234_50, 0].map((cents) => money(cents, "CAD", { signed: true }))).toEqual([
      "−$0.30",
      "+$5.00",
      "+$1,234.50",
      "$0.00",
    ]);
  });
  test.each([
    ["$1,234.50", 123450, false],
    ["-45", -4500, true],
    ["(45)", -4500, true],
    ["+1.005", 101, true],
    ["0.1", 10, false],
    ["12,50", 1250, false],
    ["-1 234,5 $", -123450, true],
    ["1,234", 123400, false],
    ["1 234,50", 123450, false],
    ["$1,234,567.8", 123456780, false],
    [",5", 50, false],
    ["5,", 500, false],
    ["1234,", 123400, false],
    ["1,234,", 123400, false],
    ["CA$ 12", 1200, false],
    ["1 234 567.89", 123456789, false],
  ])("reads %s", (text, cents, signed) => expect(parseMoney(text)).toEqual({ cents, signed }));

  test.each([
    "",
    "abc",
    "1.2.3",
    "--5",
    "1 234,567",
    "1234,567",
    "0,125",
    "1.234,50",
    "1,23,456",
    ",",
  ])("doesn’t read “%s”", (text) => expect(parseMoney(text)).toBeNull());

  test("shows cents with a sign", () => {
    expect(money(-123450, "CAD")).toBe("−$1,234.50");
    expect(money(500, "CAD", { signed: true })).toBe("+$5.00");
  });

  test("adds up each currency on its own", () => {
    const cad = { cents: 1000, currency: "CAD" } as const;
    const usd = { cents: -250, currency: "USD" } as const;
    expect(sumText([cad, usd, cad], "CAD")).toBe("$20.00 − US$2.50");
    expect(sumText([usd], "CAD")).toBe("−US$2.50");
    expect(sumText([], "CAD")).toBe("$0.00");
    expect(sumTexts([cad, usd], "CAD")).toEqual(["$10.00", "− US$2.50"]);
  });
});

test("ids are UUIDs that sort in the order they were made", () => {
  const ids = Array.from({ length: 200 }, () => uuidv7());
  expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect([...ids].sort()).toEqual(ids);
  expect(new Set(ids).size).toBe(200);
});

test("shortens amounts", () => {
  expect(compactMoney(0, "CAD")).toBe("$0");
  expect(compactMoney(950_00, "CAD")).toBe("$950");
  expect(compactMoney(25_412_40, "CAD", 1)).toBe("$25.4K");
  expect(compactMoney(-1_250_000_00, "CAD")).toBe("−$1.25M");
  expect(compactMoney(999_999_00, "CAD", 0)).toBe("$1M");
  expect(compactMoney(999_400_00, "CAD", 0)).toBe("$999K");
  expect(compactMoney(2_000_000_000_00, "USD")).toBe("US$2B");
});
