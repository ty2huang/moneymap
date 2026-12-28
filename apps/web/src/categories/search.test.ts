import { makeBook } from "@moneymap/client/categories/book";
import type { Category } from "@moneymap/client/data/model";
import { expect, test } from "vitest";
import { searchCategories } from "./search";

const category = (id: string, parentId: string | null = null, hidden = false): Category => ({
  id,
  parentId,
  hidden,
  name: id,
  type: "expense",
  icon: "",
  builtin: true,
  defaultPosition: 0,
  customPosition: null,
});
const all = [
  category("Food"),
  category("Groceries", "Food"),
  category("Restaurants", "Food"),
  category("Pet food", "Food", true),
  category("Pets"),
  category("Vet", "Pets"),
  category("Old rent", null, true),
];
const book = makeBook(new Map(all.map((x) => [x.id, x])), "default");

function find(q: string, { isShowingHidden = false, addingTo = null as string | null } = {}) {
  const { categoriesOf, subsOf } = searchCategories(book, { q, isShowingHidden, addingTo });
  return categoriesOf("expense").map((x) => [x.name, ...subsOf(x).map(({ name }) => name)]);
}

test("without a search, everything shows except what's hidden", () => {
  expect(find(" ")).toEqual([
    ["Food", "Groceries", "Restaurants"],
    ["Pets", "Vet"],
  ]);
  expect(find("", { isShowingHidden: true })).toContainEqual(["Old rent"]);
});

test("a category found by its own name shows everything in it", () => {
  expect(find("FOOD")).toEqual([["Food", "Groceries", "Restaurants"]]);
});

test("a category found by its subcategories shows only those", () => {
  expect(find("rest ")).toEqual([["Food", "Restaurants"]]);
  expect(find("nothing")).toEqual([]);
});

test("finds what's hidden only while that shows", () => {
  expect(find("rent")).toEqual([]);
  expect(find("rent", { isShowingHidden: true })).toEqual([["Old rent"]]);
  expect(find("pet", { isShowingHidden: true })).toEqual([
    ["Food", "Pet food"],
    ["Pets", "Vet"],
  ]);
});

test("a category that's being added to stays, with everything in it", () => {
  expect(find("vet", { addingTo: "Food" })).toEqual([
    ["Food", "Groceries", "Restaurants"],
    ["Pets", "Vet"],
  ]);
});
