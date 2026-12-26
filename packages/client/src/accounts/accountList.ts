import { ACCOUNT_TYPES, groupOf, isOwed } from "../data/accounts";
import type { Account, Records } from "../data/model";
import type { Balance } from "../data/reports";
import { type AmountInHome, type Currency, money, totalText } from "../lib/money";
import { inWords } from "../lib/words";
import { percentText } from "./accountFields";

// Undefined until the server has worked them out.
type Balances = ReadonlyMap<string, Balance> | undefined;

export const searchText = (a: Account) =>
  [a.name, a.institution, ACCOUNT_TYPES[a.type].label, a.last4].join(" ");

// Unknown until every balance in it is.
export function totalOf(
  accounts: readonly Account[],
  balances: Balances,
  home: Currency,
  sign: (a: Account) => 1 | -1 = () => 1,
): string {
  const amounts: AmountInHome[] = [];
  for (const a of accounts) {
    const balance = balances?.get(a.id);
    if (!balance) return "…";
    const inHome = balance.home;
    amounts.push({
      cents: sign(a) * balance.amount,
      currency: a.currency,
      inHome: inHome === null ? null : sign(a) * inHome,
    });
  }
  return totalText(amounts, home);
}

// Of the active accounts.
export function sumsOf(accounts: readonly Account[], balances: Balances, home: Currency) {
  const active = accounts.filter((a) => !a.disabledOn);
  const total = (isIn: (a: Account) => boolean) => totalOf(active.filter(isIn), balances, home);
  const owes = (a: Account) => isOwed(groupOf(a));
  return {
    held: total((a) => !owes(a)),
    owed: total(owes),
    net: totalOf(active, balances, home, (a) => (owes(a) ? -1 : 1)),
  };
}

export const accountOrder = (balances: Balances, home: Currency) => (a: Account, b: Account) =>
  Number(Boolean(a.disabledOn)) - Number(Boolean(b.disabledOn)) ||
  Number(a.currency !== home) - Number(b.currency !== home) ||
  (balances?.get(b.id)?.amount ?? 0) - (balances?.get(a.id)?.amount ?? 0) ||
  a.name.localeCompare(b.name);

// How much of a credit card's limit is used. Null for other accounts, or without a limit.
export const creditUsed = (a: Account, { amount }: Balance) =>
  a.type === "creditCard" && a.creditLimit
    ? {
        share: Math.max(0, amount / a.creditLimit),
        limit: money(a.creditLimit, a.currency, { whole: true }),
      }
    : null;

export const rateText = ({ interestRate }: Account): string =>
  interestRate === null ? "" : `${percentText(interestRate)}%`;

// What an investment has gained, or what's paid off a loan. Empty if that's nothing.
export function changeText(a: Account, { amount, growth }: Balance): string {
  const whole = (cents: number) => money(cents, a.currency, { whole: true });
  if (!isOwed(groupOf(a))) {
    // Less than half a dollar would show as $0.
    if (Math.abs(growth) < 50) return "";
    return `${whole(Math.abs(growth))} ${growth > 0 ? "gain" : "loss"}`;
  }
  const repaid = a.startBalance - amount;
  return repaid > 0 ? `${whole(repaid)} paid down` : "";
}

// A line for under its balance. Null if there's nothing to say.
export const balanceNote = (a: Account, balance: Balance): string | null =>
  [isOwed(groupOf(a)) && rateText(a), changeText(a, balance)].filter(Boolean).join(" · ") || null;

// Up to four letters.
export function institutionInitials(name: string): string {
  const [first = "", second = ""] = name.trim().split(/\s+/);
  const text = /^[A-Z]{2,4}$/.test(first) ? first : first.charAt(0) + second.charAt(0);
  return text.toUpperCase();
}

// What's deleted along with an account, such as "3 transactions and 1 transfer". Empty if there's nothing.
export function goesWith(id: string, { transaction, transfer, trade }: Records): string {
  const counts = [
    { noun: "transaction", n: [...transaction.values()].filter((t) => t.accountId === id).length },
    {
      noun: "transfer",
      n: [...transfer.values()].filter((t) => t.fromId === id || t.toId === id).length,
    },
    { noun: "trade", n: [...trade.values()].filter((t) => t.accountId === id).length },
  ];
  return inWords(
    counts.filter(({ n }) => n).map(({ noun, n }) => `${n} ${noun}${n === 1 ? "" : "s"}`),
  );
}
