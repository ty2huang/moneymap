import { describe, expect, test } from "vitest";
import type { Account } from "../data/model";
import { account } from "../data/testRecords";
import {
  type AccountContext,
  type AccountFields,
  fieldsOf,
  ownerHint,
  readAccount,
  withOnlyOwner,
} from "./accountFields";

const TODAY = "2026-12-22";
const unused = { accounts: [], hasTrades: false, hasAsset: false };
const read = (patch: Partial<AccountFields>) =>
  readAccount(
    { ...fieldsOf(null, "CAD", TODAY), name: "Card", startBalance: "10", ...patch },
    TODAY,
    null,
    unused,
  );

describe("an account’s form", () => {
  test("checks new names against every other account, even disabled ones", () => {
    const card = account("a", { name: "Visa" });
    const old = account("b", { name: "Épargne", disabledOn: TODAY });
    const context = { ...unused, accounts: [card, old, account("Σ (A+B)"), account("a}")] };
    const check = (name: string, opened: Account | null) =>
      readAccount({ ...fieldsOf(card, "CAD", TODAY), name }, TODAY, opened, context);
    expect(check(" visa ", null)).toHaveProperty("problems.name");
    expect(check(" ÉPARGNE ", card)).toHaveProperty("problems.name");
    expect(check("ς (a+b)", null)).toHaveProperty("problems.name");
    expect(check("A}", null)).toHaveProperty("problems.name");
    expect(check(".*", null)).toHaveProperty("values");
    expect(check("VISA", card)).toHaveProperty("values");
    expect(check("Travel", card)).toHaveProperty("values");
  });

  test("reads amounts as cents and rates as thousandths of a percent", () => {
    const filled = {
      type: "creditCard",
      creditLimit: "$5,000.00",
      interestRate: "19.995%",
    } as const;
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
    expect(readAccount(fieldsOf(account, "CAD", TODAY), TODAY, account, unused)).toEqual({
      values,
    });
  });

  test("keeps a start date that a new time zone put in the future", () => {
    const { values } = read({}) as { values: Omit<Account, "id" | "disabledOn"> };
    const opened = { ...values, id: "a", disabledOn: null, startOn: "2026-12-23" };
    const fields = fieldsOf(opened, "CAD", TODAY);
    expect(readAccount(fields, TODAY, opened, unused)).toHaveProperty("values");
    const moved = { ...fields, startOn: "2026-12-24" };
    expect(readAccount(moved, TODAY, opened, unused)).toHaveProperty("problems.startOn");
  });

  test("keeps a type that its trades or an asset need", () => {
    const problemFor = (type: Account["type"], uses: Partial<AccountContext>) => {
      const fields = {
        ...fieldsOf(null, "CAD", TODAY),
        name: "A",
        startBalance: "0",
        type,
        ownerId: "u",
      };
      const answer = readAccount(fields, TODAY, null, { ...unused, ...uses });
      return "problems" in answer ? answer.problems : null;
    };
    expect(problemFor("savings", { hasTrades: true })).toHaveProperty("type");
    expect(problemFor("rrsp", { hasTrades: true })).toBeNull();
    expect(problemFor("creditCard", { hasAsset: true })).toHaveProperty("type");
    expect(problemFor("autoLoan", { hasAsset: true })).toBeNull();
  });

  test("needs one person as the owner of a registered account", () => {
    expect(read({ type: "tfsa" })).toMatchObject({ problems: { ownerId: expect.any(String) } });
    expect(read({ type: "tfsa", ownerId: "u" })).toMatchObject({ values: { ownerId: "u" } });
    expect(read({ type: "nonRegistered" })).toMatchObject({ values: { ownerId: null } });
    expect(ownerHint({ type: "rrsp" })).toContain("RRSPs can’t be joint");
    expect(ownerHint({ type: "savings" })).toBeNull();

    const choose = (patch: Partial<AccountFields>) => ({
      ...fieldsOf(null, "CAD", TODAY),
      ...patch,
    });
    const me = { userId: "u", name: "Jordan", role: "owner" } as const;
    const left = { userId: "x", name: "Alex", role: "editor", hasLeft: true } as const;
    const sam = { userId: "v", name: "Sam", role: "editor" } as const;
    expect(withOnlyOwner(choose({ type: "fhsa" }), null, [me, left]).ownerId).toBe("u");
    expect(withOnlyOwner(choose({ type: "fhsa" }), null, [me, sam]).ownerId).toBe("");
    expect(withOnlyOwner(choose({ type: "savings" }), null, [me]).ownerId).toBe("");
    expect(withOnlyOwner(choose({ type: "rrsp", ownerId: "v" }), null, [me]).ownerId).toBe("v");
    const joint = { type: "tfsa" } as Account;
    expect(withOnlyOwner(choose({ type: "tfsa" }), joint, [me]).ownerId).toBe("");
    expect(withOnlyOwner(choose({ type: "rrsp" }), joint, [me]).ownerId).toBe("u");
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
    ["interestRate", { type: "mortgage", interestRate: "4,125%" }],
  ])("explains what’s wrong with the %s", (field, patch) => {
    const result = read(patch);
    expect("problems" in result && Object.keys(result.problems)).toEqual([field]);
  });

  test("an overdrawn chequing account is fine", () => {
    expect(read({ startBalance: "-5" })).toMatchObject({ values: { startBalance: -500 } });
  });
});
