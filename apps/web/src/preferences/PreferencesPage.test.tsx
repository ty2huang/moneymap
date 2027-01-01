import { HouseholdClient } from "@moneymap/client/data/client";
import type { HouseholdSettings } from "@moneymap/client/data/model";
import { byId } from "@moneymap/client/data/testRecords";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { browser } from "../app/browser";
import { HouseholdContext } from "../app/household";
import { PreferencesPage } from "./PreferencesPage";

afterEach(cleanup);

const me = { userId: "u_1", name: "Jordan Lee", role: "owner", hasLeft: false } as const;
const settings: HouseholdSettings = {
  id: "household",
  currency: "CAD",
  startFrom: null,
  startSkips: [],
  categorySuggestion: "most-recent",
};

function open(protocol: number) {
  const client = new HouseholdClient({
    device: browser,
    getAccess: () => new Promise(() => {}),
    appVersion: "",
  });
  const save = vi.spyOn(client, "save").mockResolvedValue({ saved: true, refused: [] });
  const { records } = client.store.getState();
  client.store.setState({
    status: "live",
    role: "owner",
    protocol,
    records: { ...records, householdSettings: byId([settings]) },
  });
  render(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <PreferencesPage />
    </HouseholdContext>,
  );
  return save;
}

test("changes how categories are suggested", () => {
  const save = open(6);
  const choice = screen.getByRole("combobox", { name: "Suggested category" });
  expect(choice).toHaveProperty("value", "most-recent");
  fireEvent.change(choice, { target: { value: "most-common" } });
  expect(save.mock.calls[0]?.[0]).toEqual([
    {
      op: "update",
      kind: "householdSettings",
      id: "household",
      patch: { categorySuggestion: "most-common" },
    },
  ]);
});

test("leaves that out if the home server can't save it", () => {
  open(5);
  expect(screen.getByRole("combobox", { name: "Start date" })).toBeDefined();
  expect(screen.queryByRole("combobox", { name: "Suggested category" })).toBeNull();
});
