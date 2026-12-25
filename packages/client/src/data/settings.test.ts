import { expect, test } from "vitest";
import { roomDay } from "./plans";
import { startText } from "./startDate";
import { regionOf, zonesByRegion, zoneText } from "./zones";

test("names time zones", () => {
  expect(zoneText("America/Toronto")).toBe("Eastern — Toronto");
  expect(zoneText("America/Toronto", { inSentence: true })).toBe("Eastern (Toronto)");
  expect(zoneText("America/Kentucky/Louisville")).toBe("Louisville, Kentucky");
  expect(zoneText("UTC")).toBe("UTC");
});

test("lists time zones by region, with the current one even if the browser doesn’t know it", () => {
  const regions = zonesByRegion("Mars/Olympus_Mons");
  expect([...regions.keys()].slice(0, 2)).toEqual(["Canada", "United States"]);
  expect(regions.get("Mars")).toEqual(["Mars/Olympus_Mons"]);
  expect(regionOf("America/Toronto")).toBe("Canada");
  expect(regionOf("Etc/GMT+5")).toBe("Other");
});

test("says what a start date is", () => {
  expect([null, "this-year", "last-12", "2025", "2025-06"].map(startText)).toEqual([
    "all dates",
    "this year",
    "the last 12 months",
    "2025",
    "Jun 2025",
  ]);
});

test("RRSP room counts from the 61st day of the year once the notices have come, and the others’ from January", () => {
  expect(roomDay("tfsa", "2026-12-23")).toBe("2026-01-01");
  expect(roomDay("rrsp", "2026-12-23")).toBe("2026-03-02");
  expect(roomDay("rrsp", "2026-05-31")).toBe("2025-03-02");
  expect(roomDay("rrsp", "2026-06-01")).toBe("2026-03-02");
});
