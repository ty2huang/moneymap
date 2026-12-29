import type { HouseholdClient, UnsavedCommit } from "@moneymap/client/data/client";
import { noRecords } from "@moneymap/client/data/model";
import { account } from "@moneymap/client/data/testRecords";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "./household";
import { ReviewChanges } from "./ReviewChanges";

afterEach(cleanup);

test("reviewing a later save keeps earlier changes and compares with the latest records", async () => {
  const me = { userId: "sam", name: "Sam", role: "owner" } as const;
  const records = noRecords();
  const row = account("everyday", { name: "Everyday", startBalance: 500 });
  const edits: UnsavedCommit[] = [
    {
      commitId: "first",
      origin: "edit",
      shown: [],
      allOrNothing: false,
      edits: [{ kind: "account", op: "create", id: row.id, record: row }],
    },
    {
      commitId: "second",
      origin: "edit",
      shown: [],
      allOrNothing: false,
      edits: [{ kind: "account", op: "update", id: row.id, patch: { startBalance: 999 } }],
    },
  ];
  const store = createStore(() => ({
    status: "live",
    unsaved: 2,
    review: edits,
    records: { ...records, account: new Map([[row.id, row]]) },
  }));
  const discardReviewed = vi.fn(() => true);
  const abandonReviewed = vi.fn((id: string) => {
    store.setState((s) => ({
      review: s.review.filter((c) => c.commitId !== id),
      unsaved: s.unsaved - 1,
    }));
    return true;
  });
  const client = { store, discardReviewed, abandonReviewed } as unknown as HouseholdClient;
  render(
    <HouseholdContext value={{ me, people: [me], client }}>
      <ReviewChanges />
      <main id="main" tabIndex={-1} />
    </HouseholdContext>,
  );
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  click("Review unconfirmed changes (2)");
  expect(await screen.findByText(/already exists/)).toBeDefined();
  expect(screen.getByText(/5\.00 → 5\.00/)).toBeDefined();
  click("Next");
  expect(await screen.findByText(/5\.00 → 9\.99/)).toBeDefined();
  act(() => store.setState({ unsaved: 3 }));
  expect(screen.getByText(/Waiting for the home server/)).toBeDefined();
  click("Remove this local copy");
  expect(discardReviewed).not.toHaveBeenCalled();
  act(() =>
    store.setState({
      unsaved: 2,
      records: { ...records, account: new Map([[row.id, { ...row, startBalance: 600 }]]) },
    }),
  );
  expect(await screen.findByText(/6\.00 → 9\.99/)).toBeDefined();
  expect(discardReviewed).not.toHaveBeenCalled();
  click("Remove this local copy");
  expect(discardReviewed).toHaveBeenCalledExactlyOnceWith("second");
  act(() => store.setState({ status: "connecting" }));
  click("Review unconfirmed changes (2)");
  expect(await screen.findByText(/Waiting for the home server/)).toBeDefined();
  expect(screen.queryByText(/already exists/)).toBeNull();
  click("Discard without comparing…");
  click("Go back");
  expect(abandonReviewed).not.toHaveBeenCalled();
  click("Discard without comparing…");
  click("Discard permanently");
  expect(abandonReviewed).toHaveBeenCalledExactlyOnceWith("first");
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Review unconfirmed changes (1)" }),
    ),
  );
  click("Review unconfirmed changes (1)");
  click("Discard without comparing…");
  click("Discard permanently");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("main")));
});
