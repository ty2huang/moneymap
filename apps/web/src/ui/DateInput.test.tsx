import type { HouseholdClient } from "@moneymap/client/data/client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { DateInput } from "./DateInput";
import { RecordDialog } from "./Dialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("a disconnect closes an open calendar but leaves record details readable", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const store = createStore(() => ({ status: "live" }));
  const client = { store } as unknown as HouseholdClient;
  const me = { userId: "sam", name: "Sam", role: "owner" } as const;
  const change = vi.fn();
  render(
    <HouseholdContext value={{ me, people: [me], client }}>
      <RecordDialog title="Payment" onClose={() => {}}>
        <p>Paid back $42</p>
        <DateInput field={{ id: "date" }} value="2026-12-01" onChange={change} />
      </RecordDialog>
    </HouseholdContext>,
  );
  const trigger = screen.getByRole<HTMLButtonElement>("button", { name: "Open calendar" });
  fireEvent.click(trigger);
  expect(await screen.findByLabelText("Choose a date")).toBeDefined();
  act(() => store.setState({ status: "connecting" }));
  expect(screen.queryByLabelText("Choose a date")).toBeNull();
  expect(trigger.matches(":disabled")).toBe(true);
  expect(screen.getByText("Paid back $42").closest("[inert]")).toBeNull();
  act(() => store.setState({ status: "live" }));
  expect(trigger.matches(":disabled")).toBe(false);
  expect(screen.queryByLabelText("Choose a date")).toBeNull();
  expect(change).not.toHaveBeenCalled();
});
