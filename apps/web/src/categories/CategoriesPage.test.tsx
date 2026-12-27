import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Category, Edit } from "@moneymap/client/data/model";
import { Whereabouts } from "@moneymap/client/data/presence";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { CategoriesPage } from "./CategoriesPage";

afterEach(cleanup);

const category = (
  id: string,
  customPosition: number,
  parentId: string | null = null,
): Category => ({
  id,
  parentId,
  customPosition,
  name: id,
  type: "expense",
  icon: "",
  hidden: false,
  builtin: false,
  defaultPosition: 0,
});
const CATEGORIES = [
  category("Food", 0),
  category("Pet snacks", 0, "Food"),
  category("Restaurants", 1, "Food"),
  category("Snacks", 2, "Food"),
  category("Travel", 1),
];

function renderPage() {
  const records = {
    category: new Map(CATEGORIES.map((x) => [x.id, x])),
    memberSettings: new Map(),
    transaction: new Map(),
  };
  const store = createStore(() => ({ status: "live", role: "owner", records }));
  const save = vi.fn(async (edits: Edit[]) => {
    const added = edits.flatMap((x) =>
      x.op === "create" && x.kind === "category" ? [[x.id, x.record] as const] : [],
    );
    store.setState({ records: { ...records, category: new Map([...records.category, ...added]) } });
    return { refused: [] };
  });
  const client = {
    store,
    save,
    presence: new Whereabouts(() => true),
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" as const };
  render(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <CategoriesPage />
    </HouseholdContext>,
  );
  return save;
}

const searchBox = () => screen.getByRole<HTMLInputElement>("searchbox");
const searchFor = (q: string) => fireEvent.change(searchBox(), { target: { value: q } });
const shown = () => screen.queryAllByRole("heading", { level: 3 }).map((x) => x.textContent);

test("a move during a search steps over what isn’t found", () => {
  const save = renderPage();
  searchFor("snacks");
  expect(screen.queryByRole("button", { name: /^Restaurants/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Pet snacks/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Move right" }));

  const positions = save.mock.calls[0]?.[0].map((edit) => "patch" in edit && [edit.id, edit.patch]);
  expect(positions).toEqual([
    ["Restaurants", { customPosition: 0 }],
    ["Snacks", { customPosition: 1 }],
    ["Pet snacks", { customPosition: 2 }],
  ]);
});

test("a field left open doesn’t keep its category in a new search", () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Add a subcategory to Food" }));
  searchFor("travel");
  expect(shown()).toEqual(["Travel"]);
});

test("a new category shows with all others, whatever was searched for", () => {
  renderPage();
  searchFor("travel");
  fireEvent.click(screen.getByRole("button", { name: "Add category" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Gifts" } });
  fireEvent.submit(screen.getByRole("dialog").querySelector("form") as HTMLFormElement);
  expect(searchBox().value).toBe("");
  expect(shown()).toEqual(["Food", "Travel", "Gifts"]);
  expect(screen.getByRole("textbox", { name: "New subcategory in Gifts" })).toBeTruthy();
});
