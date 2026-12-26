import { expect, test } from "vitest";
import { timeZones } from "./timeZones";

test("lists time zones that exist", () => {
  const zones = timeZones();
  expect(zones).toContain("America/Toronto");
  expect(new Set(zones).size).toBe(zones.length);
  for (const zone of zones) {
    expect(() => new Intl.DateTimeFormat("en", { timeZone: zone })).not.toThrow();
  }
});
