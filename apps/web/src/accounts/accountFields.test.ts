import { describe, expect, test } from "vitest";
import type { Account } from "../data/model";
import { type AccountFields, fieldsOf, readAccount } from "./accountFields";

const TODAY = "2026-12-22";
const read = (patch: Partial<AccountFields>) =>
  readAccount(
    { ...fieldsOf(null, "CAD", TODAY), name: "Card", startBalance: "10", ...patch },
    TODAY,
    null,
  );

describe("an account’s form", () => {
  test("reads amounts as cents and rates as thousandths of a percent", () => {
    const filled = { type: "creditCard", creditLimit: "$5,000", interestRate: "19.995%" } as const;
    expect(read({ ...filled, startBalance: "1,250.40" })).toMatchObject({
      values: { startBalance: 125040, creditLimit: 500000, interestRate: 19995, ownerId: null },
    });
  });

  test("gives back what it was filled with", () => {
    const account: Account = {
      id: "a",
      name: "Car",
      type: "autoLoan",
      currency: "USD",
      institution: "Bank",
      ...{
        last4: "0042",
        ownerId: "u",
        startOn: "2026-01-05",
        startBalance: 1999,
        disabledOn: null,
      },
      creditLimit: null,
      interestRate: 4890,
    };
    const { id, disabledOn, ...values } = account;
    expect(readAccount(fieldsOf(account, "CAD", TODAY), TODAY, account)).toEqual({ values });
  });

  test("keeps a start date that a new time zone put in the future", () => {
    const { values } = read({}) as { values: Omit<Account, "id" | "disabledOn"> };
    const opened = { ...values, id: "a", disabledOn: null, startOn: "2026-12-23" };
    const fields = fieldsOf(opened, "CAD", TODAY);
    expect(readAccount(fields, TODAY, opened)).toHaveProperty("values");
    const moved = { ...fields, startOn: "2026-12-24" };
    expect(readAccount(moved, TODAY, opened)).toHaveProperty("problems.startOn");
  });

  test("leaves out what doesn’t apply to the type", () => {
    expect(read({ type: "savings", creditLimit: "500", interestRate: "x" })).toMatchObject({
      values: { creditLimit: null, interestRate: null },
    });
  });

  test.each<[keyof AccountFields, Partial<AccountFields>]>([
    ["name", { name: " " }],
    ["last4", { last4: "123" }],
    ["startOn", { startOn: "2026-12-23" }],
    ["startOn", { startOn: "" }],
    ["startBalance", { startBalance: "" }],
    ["startBalance", { type: "mortgage", startBalance: "-5" }],
    ["creditLimit", { type: "creditCard", creditLimit: "-1" }],
    ["interestRate", { type: "mortgage", interestRate: "101" }],
  ])("explains what’s wrong with the %s", (field, patch) => {
    const result = read(patch);
    expect("problems" in result && Object.keys(result.problems)).toEqual([field]);
  });

  test("an overdrawn chequing account is fine", () => {
    expect(read({ startBalance: "-5" })).toMatchObject({ values: { startBalance: -500 } });
  });
});
