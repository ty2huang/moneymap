import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fmtMoment, setTimeZone, todayISO } from "./dates";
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
  setTimeZone("UTC");
  vi.setSystemTime(Date.UTC(2026, 0, 31, 12));
  const day = dayStore(() => () => {});
  const stop = day.subscribe(() => {});
  setTimeZone("Asia/Tokyo");
  expect(day.getState().today).toBe("2026-01-31");
  vi.advanceTimersByTime(3 * 3_600_000);
  expect(day.getState().today).toBe("2026-02-01");
  stop();
});

test("knows the day in a time zone that this device doesn't know", () => {
  setTimeZone("America/New_Town", "-05:00");
  expect(todayISO(new Date("2026-07-02T04:59:00Z"))).toBe("2026-07-01");
  setTimeZone("America/New_Town", "-04:00");
  expect(todayISO(new Date("2026-07-02T04:59:00Z"))).toBe("2026-07-02");
  expect(fmtMoment(new Date("2026-01-02T04:59:00Z"))).toMatch(/^Jan 2, 2026, 4:59\sAM UTC$/);
  setTimeZone("America/Toronto", "-05:00");
  expect(todayISO(new Date("2026-07-02T04:59:00Z"))).toBe("2026-07-02");
});

test("knows the day in a time zone that is only an offset", () => {
  setTimeZone("-03:30");
  expect(todayISO(new Date("2026-07-02T03:29:00Z"))).toBe("2026-07-01");
  expect(todayISO(new Date("2026-07-02T03:30:00Z"))).toBe("2026-07-02");
  expect(fmtMoment(new Date("2026-07-02T03:29:00Z"))).toMatch(/^Jul 1, 2026, 11:59\sPM$/);
});
