import { expect, test } from "vitest";
import { makeBook } from "../categories/book";
import { linkOptions } from "./links";
import {
  leftText,
  listedOptions,
  pickedAlready,
  readPicked,
  suggestedAmount,
  summaryOf,
  withPick,
} from "./picking";
import { records, row, rows } from "./testTransactions";

const book = makeBook(records.category, "default");
function picking(id: string, canEdit = true) {
  const options = linkOptions(row(id), rows, records.reimbursement);
  return { row: row(id), options, canEdit, accountName: (x: string) => x, book };
}

test("starts with what’s linked, and suggests as much as is still needed", () => {
  const context = picking("lunch");
  const picked = pickedAlready(context.options);
  expect([...picked]).toEqual([["pay", "40.00"]]);
  expect(summaryOf(context.row, picked).parts.map((x) => x.cents)).toEqual([6000, 4000, 2000]);
  const [pay] = context.options;
  if (!pay) throw new Error("There's nothing to link");
  expect(suggestedAmount(context.row, new Map(), pay)).toBe("60.00");
  expect(leftText(context.row, pay)).toBe("$80.00 available");
});

test("lists what’s probably meant, unless someone asks for all of it", () => {
  const context = picking("pay");
  const ids = (isAll: boolean, search = "") =>
    listedOptions(context, pickedAlready(context.options), search, isAll).map((x) => x.id);
  expect(ids(false)[0]).toBe("lunch");
  expect(ids(true).length).toBeGreaterThan(ids(false).length);
  expect(ids(true, "diner")).toEqual(["lunch"]);
});

test("reads only the changes, and says what’s wrong with an amount", () => {
  const context = picking("lunch");
  const picked = pickedAlready(context.options);
  expect(readPicked(context, picked)).toEqual({ changes: [] });
  expect(readPicked(context, withPick(picked, "pay", "50"))).toMatchObject({
    changes: [{ otherId: "pay", amount: 5000, before: { amount: 4000 } }],
  });
  expect(readPicked(context, withPick(picked, "pay", null))).toMatchObject({
    changes: [{ otherId: "pay", amount: 0 }],
  });
  const problemWith = (text: string) => readPicked(context, withPick(picked, "pay", text));
  expect(problemWith("")).toMatchObject({ problem: { message: "Enter how much, or untick it." } });
  expect(problemWith("9,999.00")).toMatchObject({
    problem: { message: "Only $80.00 of this deposit is available." },
  });
});
