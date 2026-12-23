import { expect, test } from "vitest";
import { calendarKey, hasPage, openCalendar, pickDate, turnPage, zoomOut } from "./calendarState";

const atOf = (step: ReturnType<typeof calendarKey>) =>
  step && typeof step === "object" && "state" in step ? step.state.at : step;

test("a calendar with a last day never goes past it", () => {
  const open = openCalendar("2026-12-20", "2026-12-23");
  expect(openCalendar("2027-02-01", "2026-12-23").at).toBe("2026-12-23");
  expect(atOf(calendarKey(open, "ArrowRight"))).toBe("2026-12-21");
  expect(atOf(calendarKey(open, "ArrowDown"))).toBe("2026-12-23");
  expect(atOf(calendarKey(open, "PageDown"))).toBe("2026-12-23");
  expect(turnPage(open, 1).at).toBe("2026-12-23");
  expect(atOf(pickDate({ ...open, view: "months" }, "2027-03-20"))).toBe("2026-12-23");
});

test("only pages with a day to pick can be opened", () => {
  const open = openCalendar("2026-11-30", "2026-12-01");
  expect(hasPage(open, 1)).toBe(true);
  expect(hasPage(turnPage(open, 1), 1)).toBe(false);
  expect(hasPage(open, -1)).toBe(true);
  expect(hasPage(zoomOut(open), 1)).toBe(false);
  expect(hasPage(openCalendar("2026-11-30"), 1)).toBe(true);
});
