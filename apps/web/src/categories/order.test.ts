import { makeBook } from "@moneymap/client/categories/book";
import type { Category, Edit } from "@moneymap/client/data/model";
import { describe, expect, test } from "vitest";
import { nameProblem } from "./names";
import { orderEdits } from "./order";

const category = (id: string, defaultPosition: number, patch: Partial<Category> = {}) =>
  [
    id,
    {
      id,
      type: "expense",
      name: id,
      parentId: null,
      icon: "tag",
      builtin: true,
      defaultPosition,
      customPosition: null,
      hidden: false,
      ...patch,
    },
  ] as const;
const records = new Map<string, Category>([
  category("Rent", 0),
  category("Food", 1),
  category("Travel", 2),
  category("Snacks", 0, { parentId: "Food" }),
  category("Groceries", 1, { parentId: "Food", hidden: true }),
  category("Salary", 0, { type: "income" }),
]);
const save = (from: ReadonlyMap<string, Category>, edits: Edit[]) => {
  const next = new Map(from);
  for (const edit of edits) {
    const before = next.get(edit.id);
    if (before && edit.kind === "category" && edit.op === "update") {
      next.set(edit.id, { ...before, ...edit.patch });
    }
  }
  return next;
};
const customNames = (from: ReadonlyMap<string, Category>) => {
  const book = makeBook(from, "custom");
  return book.categories.flatMap((x) => [x, ...book.subsOf(x)]).map((x) => x.name);
};

describe("the custom order", () => {
  test("a move changes only the list it’s in", () => {
    const move = { id: "Travel", to: { before: "Food" } };
    const edits = orderEdits(makeBook(records, "custom"), records, move);
    expect(edits.map(({ id }) => id).sort()).toEqual(["Food", "Rent", "Travel"]);
    expect(customNames(save(records, edits))).toEqual([
      ...["Rent", "Travel", "Food", "Snacks", "Groceries"],
      "Salary",
    ]);
  });

  test("a move in another sort makes that whole order the custom one", () => {
    const move = { id: "Food", to: { after: "Travel" } };
    const edits = orderEdits(makeBook(records, "name"), records, move);
    expect(customNames(save(records, edits))).toEqual([
      ...["Rent", "Travel", "Food", "Groceries", "Snacks"],
      "Salary",
    ]);
  });

  test("saving the order it already has changes nothing", () => {
    expect(orderEdits(makeBook(records, "default"), records)).toEqual([]);
    const saved = save(records, orderEdits(makeBook(records, "name"), records));
    expect(orderEdits(makeBook(saved, "name"), saved)).toEqual([]);
    expect(orderEdits(makeBook(saved, "default"), saved)).not.toEqual([]);
  });

  test("one added later goes last", () => {
    const saved = save(records, orderEdits(makeBook(records, "name"), records));
    const added = new Map([...saved, category("Books", 3)]);
    expect(customNames(added).slice(-2)).toEqual(["Books", "Salary"]);
  });
});

describe("a name", () => {
  const book = makeBook(records, "default");
  const problem = (name: string, patch: { id?: string; parentId?: string } = {}) =>
    nameProblem(book, { type: "expense", parentId: null, ...patch, name });

  test("is needed", () => expect(problem("  ")).toBe("Enter a name."));
  test("is unique in its list, whatever its case", () => {
    expect(problem(" food ")).toContain("called “Food”");
    expect(problem("Food", { id: "Food" })).toBeUndefined();
    expect(problem("Salary")).toBeUndefined();
    expect(problem("Snacks")).toBeUndefined();
  });
  test("used by a hidden one says so", () => {
    expect(problem("groceries", { parentId: "Food" })).toContain("Unhide it instead");
  });
});
