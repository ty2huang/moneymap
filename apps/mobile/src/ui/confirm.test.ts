import type { HouseholdClient } from "@moneymap/client/data/client";
import { expect, test, vi } from "vitest";
import { confirmEdit } from "./confirm";

const alert = vi.hoisted(() => vi.fn());
vi.mock("react-native", () => ({ Platform: { OS: "android" }, Alert: { alert } }));
vi.mock("./toast", () => ({ toast: vi.fn() }));

test.each([
  ["live", "original", "editor", 1],
  ["live", "restored", "editor", 0],
  ["connecting", "original", "editor", 0],
  ["live", "original", "viewer", 0],
] as const)("confirming a delete while %s on %s as %s", (status, epoch, role, calls) => {
  const state = { epoch: "original", status: "live", role: "editor" };
  const client = {
    get epoch() {
      return state.epoch;
    },
    store: { getState: () => state },
  } as unknown as HouseholdClient;
  const onConfirm = vi.fn();
  confirmEdit(client, { title: "Delete?", text: "Remove this row", action: "Delete", onConfirm });
  Object.assign(state, { status, epoch, role });
  alert.mock.lastCall?.[2][1].onPress();
  expect(onConfirm).toHaveBeenCalledTimes(calls);
});
