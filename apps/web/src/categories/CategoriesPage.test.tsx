import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Category, Edit } from "@moneymap/client/data/model";
import { Whereabouts } from "@moneymap/client/data/presence";
import { sleep } from "@moneymap/client/lib/sleep";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { CategoriesPage } from "./CategoriesPage";
import { setView } from "./look";

afterEach(() => {
  cleanup();
  setView("pills");
});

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

function renderPage(categories = CATEGORIES) {
  const records = {
    category: new Map(categories.map((x) => [x.id, x])),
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
  return { save, store };
}

const searchBox = () => screen.getByRole<HTMLInputElement>("searchbox");
const searchFor = (q: string) => fireEvent.change(searchBox(), { target: { value: q } });
const shown = () => screen.queryAllByRole("heading", { level: 3 }).map((x) => x.textContent);

const grips = () => document.querySelectorAll(".grip").length;
const movesOf = (name: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  const labels = screen.getAllByRole("menuitem").map((x) => x.textContent);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  return labels.filter((x) => x?.startsWith("Move"));
};
// Past the end of every row, since nothing has a size here.
async function drag(from: Element) {
  fireEvent.pointerDown(from, { button: 0, pointerType: "mouse", pointerId: 1 });
  fireEvent.pointerMove(document, { pointerId: 1, clientX: 50, clientY: 50 });
  fireEvent.pointerUp(document, { pointerId: 1 });
  // A click right after a drag is ignored.
  await sleep(0);
}

test("a move steps over what’s hidden", () => {
  const { save } = renderPage(CATEGORIES.map((x) => ({ ...x, hidden: x.id === "Restaurants" })));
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

test("the order can’t be changed during a search", async () => {
  Element.prototype.setPointerCapture = () => {};
  const { save } = renderPage();
  const petSnacks = () => screen.getByRole("button", { name: /^Pet snacks/ });
  searchFor("snacks");
  expect(grips()).toBe(0);
  expect(movesOf(/^Actions for Food/)).toEqual([]);
  expect(movesOf(/^Pet snacks/)).toEqual([]);
  await drag(petSnacks());
  expect(save).not.toHaveBeenCalled();

  searchFor("");
  expect(grips()).toBe(2);
  expect(movesOf(/^Actions for Food/)).toEqual(["Move up", "Move down"]);
  expect(movesOf(/^Pet snacks/)).toEqual(["Move left", "Move right"]);
  await drag(petSnacks());
  expect(save).toHaveBeenCalledOnce();
});

test("a drag stops when editing is disabled, even if the pointer is released after reconnect", () => {
  Element.prototype.setPointerCapture = () => {};
  const { save, store } = renderPage();
  const item = screen.getByRole("button", { name: /^Pet snacks/ });
  fireEvent.pointerDown(item, { button: 0, pointerType: "mouse", pointerId: 1 });
  fireEvent.pointerMove(document, { pointerId: 1, clientX: 50, clientY: 150 });
  expect(document.querySelector(".drag-ghost")).not.toBeNull();
  act(() => store.setState({ status: "connecting" }));
  expect(document.querySelector(".drag-ghost")).toBeNull();
  act(() => store.setState({ status: "live" }));
  fireEvent.pointerUp(document, { pointerId: 1 });
  expect(save).not.toHaveBeenCalled();
});

test("the list’s subcategories have no grips during a search either", () => {
  renderPage();
  fireEvent.click(screen.getByRole("radio", { name: "List" }));
  expect(grips()).toBe(5);
  searchFor("snacks");
  expect(grips()).toBe(0);
});

test.each(["pills", "list"] as const)(
  "keeps an unfinished first subcategory while reconnecting in %s",
  (view) => {
    setView(view);
    const { store, save } = renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Add a subcategory to Travel" }));
    const draft = () =>
      screen.getByRole<HTMLInputElement>("textbox", { name: "New subcategory in Travel" });
    fireEvent.change(draft(), { target: { value: "Trains" } });
    act(() => store.setState({ status: "connecting" }));
    expect(draft().disabled).toBe(true);
    fireEvent.submit(draft().form as HTMLFormElement);
    expect(save).not.toHaveBeenCalled();
    act(() => store.setState({ status: "live" }));
    expect(draft().value).toBe("Trains");
    expect(draft().disabled).toBe(false);
  },
);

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
