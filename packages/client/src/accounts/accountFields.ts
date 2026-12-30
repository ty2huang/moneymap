import { groupOf, isOwed, sameAccountName } from "../data/accounts";
import type { Account, AccountType, Member } from "../data/model";
import { PLANS, planOf } from "../data/plans";
import { type Currency, centsText, parseMoney } from "../lib/money";
import { numberError } from "../lib/typedNumber";

// What's typed in the form.
export interface AccountFields {
  name: string;
  type: AccountType;
  institution: string;
  // Empty if it's joint, or if nobody was chosen yet for one that can't be.
  ownerId: string;
  last4: string;
  startOn: string;
  currency: Currency;
  startBalance: string;
  creditLimit: string;
  interestRate: string;
}
export interface AccountContext {
  accounts: Iterable<Account>;
  hasTrades: boolean;
  // As the loan on it.
  hasAsset: boolean;
}
export type AccountProblems = Partial<Record<keyof AccountFields, string>>;

export const percentText = (thousandths: number) => String(thousandths / 1000);

export function fieldsOf(account: Account | null, home: Currency, today: string): AccountFields {
  const text = <T>(value: T | null | undefined, write: (value: T) => string) =>
    value == null ? "" : write(value);
  return {
    name: account?.name ?? "",
    type: account?.type ?? "chequing",
    institution: account?.institution ?? "",
    ownerId: account?.ownerId ?? "",
    last4: account?.last4 ?? "",
    startOn: account?.startOn ?? today,
    currency: account?.currency ?? home,
    startBalance: text(account?.startBalance, centsText),
    creditLimit: text(account?.creditLimit, centsText),
    interestRate: text(account?.interestRate, percentText),
  };
}

// Someone who's alone doesn't have to choose who owns a registered account, unless it's one that was joint until now. The
// form keeps what was chosen, because the owner has to go again with the type.
export function withOnlyOwner(
  chosen: AccountFields,
  opened: Account | null,
  people: readonly Member[],
): AccountFields {
  const [first, ...others] = people.filter((p) => !p.hasLeft);
  const isUpToThem = !planOf(chosen) || chosen.type === opened?.type || !first || others.length > 0;
  return chosen.ownerId || isUpToThem ? chosen : { ...chosen, ownerId: first.userId };
}

// Null if it can be joint.
export function ownerHint(fields: Pick<AccountFields, "type">): string | null {
  const plan = planOf(fields);
  return plan && `The person whose name it’s in. ${PLANS[plan].label}s can’t be joint.`;
}

function parsePercent(text: string): number | null {
  const percent = /^(\d+(?:\.\d*)?|\.\d+)\s*%?$/.exec(text.trim())?.[1];
  // Not × 1000, which would turn 1.0005 into 1000.4999.
  const thousandths = percent === undefined ? Number.NaN : Math.round(Number(`${percent}e3`));
  return thousandths <= 100_000 ? thousandths : null;
}

export function readAccount(
  fields: AccountFields,
  today: string,
  // The account as it was when the form opened. Null for a new one.
  opened: Account | null,
  { accounts, hasTrades, hasAsset }: AccountContext,
): { values: Omit<Account, "id" | "disabledOn"> } | { problems: AccountProblems } {
  const problems: AccountProblems = {};
  const group = groupOf(fields);
  const name = fields.name.trim();
  const last4 = fields.last4.trim();
  if (!name) problems.name = "Give this account a name.";
  else if (name !== opened?.name) {
    const other = [...accounts].find((a) => a.id !== opened?.id && sameAccountName(a.name, name));
    if (other) {
      problems.name = other.disabledOn
        ? "A disabled account already has this name. Choose another name."
        : "Another account already has this name. Choose another name.";
    }
  }
  if (hasTrades && group !== "investment") {
    problems.type = "It has trades, so it has to stay an investment account.";
  } else if (hasAsset && group !== "loan") {
    problems.type = "It’s the loan on an asset, so it has to stay a loan.";
  }
  if (planOf(fields) && !fields.ownerId) problems.ownerId = "Choose whose account this is.";
  if (last4 && !/^\d{4}$/.test(last4)) problems.last4 = "Enter exactly 4 digits.";
  if (!fields.startOn) problems.startOn = "Pick a date.";
  else if (fields.startOn > today && fields.startOn !== opened?.startOn) {
    // Moving the household to another time zone can put today before a date that was fine.
    problems.startOn = "The date can’t be in the future.";
  }

  const startBalance = parseMoney(fields.startBalance)?.cents;
  if (startBalance === undefined) {
    problems.startBalance = numberError(
      fields.startBalance,
      "Enter a balance. Use 0 if it was empty.",
    );
  } else if (isOwed(group) && startBalance < 0) {
    problems.startBalance = "Enter the amount owed as a positive number.";
  }

  let creditLimit: number | null = null;
  if (group === "credit" && fields.creditLimit.trim()) {
    creditLimit = parseMoney(fields.creditLimit)?.cents ?? null;
    if (creditLimit === null || creditLimit < 0) {
      problems.creditLimit = numberError(fields.creditLimit, "Enter a positive amount.");
    }
  }
  let interestRate: number | null = null;
  if (isOwed(group) && fields.interestRate.trim()) {
    interestRate = parsePercent(fields.interestRate);
    if (interestRate === null) {
      problems.interestRate = numberError(fields.interestRate, "Enter a rate between 0 and 100.");
    }
  }

  if (startBalance === undefined || Object.keys(problems).length) return { problems };
  return {
    values: {
      name,
      type: fields.type,
      institution: fields.institution.trim(),
      ownerId: fields.ownerId || null,
      last4,
      startOn: fields.startOn,
      currency: fields.currency,
      startBalance,
      creditLimit,
      interestRate,
    },
  };
}
