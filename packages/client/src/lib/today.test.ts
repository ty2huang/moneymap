import { afterEach, beforeEach, expect, test, vi } from "vitest";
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
