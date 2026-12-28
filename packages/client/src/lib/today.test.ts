import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fmtMoment, setHouseholdClock, todayISO } from "./dates";
import { TORONTO } from "./testClock";
import { dayStore } from "./today";

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 0, 31, 23, 59) }));
afterEach(() => void vi.useRealTimers());

test("changes at midnight and when the app is in front again", () => {
  let look = () => {};
  const stopWatching = vi.fn();
  const day = dayStore((callBack) => {
    look = callBack;
    return stopWatching;
  });
  const stop = day.subscribe(() => {});
  expect(day.getState().today).toBe("2026-01-31");
  vi.advanceTimersByTime(60_000);
  expect(day.getState().today).toBe("2026-02-01");
  // As after a sleep, which timers don't count.
  vi.setSystemTime(new Date(2026, 1, 3, 12));
  look();
  expect(day.getState().today).toBe("2026-02-03");
  stop();
  vi.advanceTimersByTime(0);
  expect(stopWatching).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

test("changes at midnight in the household's new time zone", () => {
  setHouseholdClock([{ utcOffsetSeconds: 0 }], "UTC");
  vi.setSystemTime(Date.UTC(2026, 0, 31, 12));
  const day = dayStore(() => () => {});
  const stop = day.subscribe(() => {});
  setHouseholdClock([{ utcOffsetSeconds: 9 * 3600 }], "Asia/Tokyo");
  expect(day.getState().today).toBe("2026-01-31");
  vi.advanceTimersByTime(3 * 3_600_000);
  expect(day.getState().today).toBe("2026-02-01");
  stop();
});

test("goes by the household's clock at that moment", () => {
  setHouseholdClock(TORONTO, "America/Toronto");
  const days = ["2020-01-02T04:59:00Z", "2026-07-02T03:59:00Z", "2026-07-02T04:00:00Z"];
  expect(days.map((day) => todayISO(new Date(day)))).toEqual([
    "2020-01-01",
    "2026-07-01",
    "2026-07-02",
  ]);
  expect(fmtMoment(new Date("2026-01-02T04:59:00Z"), TORONTO)).toMatch(/^Jan 1, 2026, 11:59\sPM$/);
  expect(fmtMoment(new Date("2026-07-02T04:59:00Z"), TORONTO)).toMatch(/^Jul 2, 2026, 12:59\sAM$/);
  const always = [{ utcOffsetSeconds: -3.5 * 3600 }];
  expect(fmtMoment(new Date("2026-07-02T03:29:00Z"), always)).toMatch(/^Jul 1, 2026, 11:59\sPM$/);
});
