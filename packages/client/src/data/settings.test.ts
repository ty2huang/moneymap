import { expect, test, vi } from "vitest";
import { roomDay } from "./plans";
import { startText } from "./startDate";
import { isDeviceZone, zoneText } from "./zones";

test("names time zones", () => {
  expect(zoneText("America/Toronto")).toBe("Eastern — Toronto");
  expect(zoneText("America/Kentucky/Louisville")).toBe("Louisville, Kentucky");
  expect(zoneText("UTC")).toBe("UTC");
  expect(zoneText("Etc/GMT+5")).toBe("UTC−5, without daylight saving");
  expect(zoneText("-03:30")).toBe("UTC−3:30, without daylight saving");
  expect(zoneText("+10:30")).toBe("UTC+10:30, without daylight saving");
  expect(zoneText("Etc/GMT-10")).toBe("UTC+10, without daylight saving");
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

test("knows the device's time zone by its other names", () => {
  vi.stubEnv("TZ", "Asia/Kolkata");
  expect(["Asia/Kolkata", "Asia/Calcutta"].map(isDeviceZone)).toEqual([true, true]);
  expect(["Asia/Tokyo", "Nowhere/Land"].map(isDeviceZone)).toEqual([false, false]);
  vi.unstubAllEnvs();
});
