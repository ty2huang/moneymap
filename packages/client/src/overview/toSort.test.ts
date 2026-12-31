import { expect, test } from "vitest";
import { type Account, type Category, noRecords, type Transaction } from "../data/model";
import type { Rooms } from "../data/reports";
import { byId } from "../data/testRecords";
import { owedBack, toSort } from "./toSort";

test("adds up what's owed back, each currency on its own", () => {
  expect(owedBack([{ owed: 0, currency: "CAD" }], "CAD")).toBeNull();
  const rows = [
    { owed: 184_50, currency: "CAD" },
    { owed: 0, currency: "CAD" },
    { owed: 145_00, currency: "CAD" },
  ] as const;
  expect(owedBack(rows, "CAD")).toEqual({ text: "$329.50 owed back to you", expenses: 2 });
  expect(owedBack([...rows, { owed: 20_00, currency: "USD" }], "CAD")).toEqual({
    text: "$329.50 + US$20.00 owed back to you",
    expenses: 3,
  });
});

test("says who is over a limit, also with the same name or after leaving", () => {
  const over = (userId: string) => ({ plan: "tfsa", userId, now: { left: -1 } });
  const rooms = { people: [over("u_1"), over("u_2"), over("u_3")] } as unknown as Rooms;
  const people = ["u_1", "u_2"].map((userId) => ({
    userId,
    name: "Alex Lee",
    role: "owner" as const,
  }));
  const items = toSort(noRecords(), people, [], rooms);
  expect(items.map(({ text }) => text)).toEqual([
    "Alex Lee is over the TFSA limit",
    "Alex Lee is over the TFSA limit",
    "Former member is over the TFSA limit",
  ]);
  expect(new Set(items.map(({ key }) => key)).size).toBe(3);
});

test("asks for the owner of a registered account that has none", () => {
  const accounts = [
    { id: "a", name: "Joint TFSA", type: "tfsa", ownerId: null, disabledOn: null },
    { id: "b", name: "Old RRSP", type: "rrsp", ownerId: null, disabledOn: "2026-01-01" },
    { id: "c", name: "Retirement", type: "rrsp", ownerId: "u_1", disabledOn: null },
    { id: "d", name: "Chequing", type: "chequing", ownerId: null, disabledOn: null },
  ].map((a) => [a.id, a as Account] as const);
  const items = toSort({ ...noRecords(), account: new Map(accounts) }, [], [], undefined);
  expect(items).toEqual([
    { key: "a", page: "accounts", text: "Joint TFSA needs an owner. TFSAs can’t be joint." },
  ]);
});

test("asks for a category, and for a subcategory where there are any to choose", () => {
  const category = byId(
    [
      { id: "food", parentId: null },
      { id: "food.out", parentId: "food" },
      { id: "gifts", parentId: null },
      { id: "travel", parentId: null },
      { id: "travel.old", parentId: "travel", hidden: true },
    ].map((x) => ({ type: "expense", hidden: false, defaultPosition: 0, ...x }) as Category),
  );
  const textsFor = (...categoryIds: (string | null)[]) => {
    const all = categoryIds.map((categoryId, i) => ({ id: `${i}`, categoryId }) as Transaction);
    return toSort({ ...noRecords(), category, transaction: byId(all) }, [], [], undefined).map(
      ({ text }) => text,
    );
  };
  expect(textsFor("food.out", "gifts", "travel", "travel.old")).toEqual([]);
  expect(textsFor("food")).toEqual(["1 transaction without a category or subcategory"]);
  expect(textsFor(null, "food", "food.out", "food")).toEqual([
    "3 transactions without a category or subcategory",
  ]);
});
