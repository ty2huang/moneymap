import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { whileUsed } from "./whileUsed";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test("starts with the first subscriber and stops after the last", () => {
  const stop = vi.fn();
  const start = vi.fn(() => stop);
  const store = whileUsed(
    createStore(() => 0),
    start,
  );
  const leave = store.subscribe(() => {});
  store.subscribe(() => {})();
  vi.runAllTimers();
  expect(start).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();

  leave();
  const leaveAgain = store.subscribe(() => {});
  vi.runAllTimers();
  expect(stop).not.toHaveBeenCalled();

  leaveAgain();
  vi.runAllTimers();
  expect(stop).toHaveBeenCalledTimes(1);
  store.subscribe(() => {});
  expect(start).toHaveBeenCalledTimes(2);
});
