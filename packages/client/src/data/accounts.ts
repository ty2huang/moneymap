import type { IconName } from "../look/icons";
import type { Account, AccountType, Records } from "./model";

export type AccountGroup = "cash" | "investment" | "credit" | "loan";

export const ACCOUNT_GROUPS: { group: AccountGroup; label: string; icon: IconName }[] = [
  { group: "cash", label: "Cash & deposits", icon: "landmark" },
  { group: "investment", label: "Investments", icon: "trending" },
  { group: "credit", label: "Credit cards", icon: "card" },
  { group: "loan", label: "Loans & lines of credit", icon: "percent" },
];

export const ACCOUNT_TYPES: Record<AccountType, { label: string; group: AccountGroup }> = {
  chequing: { label: "Chequing", group: "cash" },
  savings: { label: "Savings", group: "cash" },
  cash: { label: "Cash", group: "cash" },
  tfsa: { label: "TFSA", group: "investment" },
  rrsp: { label: "RRSP", group: "investment" },
  fhsa: { label: "FHSA", group: "investment" },
  nonRegistered: { label: "Non-registered", group: "investment" },
  creditCard: { label: "Credit card", group: "credit" },
  mortgage: { label: "Mortgage", group: "loan" },
  lineOfCredit: { label: "Line of credit", group: "loan" },
  autoLoan: { label: "Auto loan", group: "loan" },
  studentLoan: { label: "Student loan", group: "loan" },
  personalLoan: { label: "Personal loan", group: "loan" },
};

export const groupOf = ({ type }: Pick<Account, "type">) => ACCOUNT_TYPES[type].group;
export const isOwed = (group: AccountGroup) => group === "credit" || group === "loan";

export const sortedAccounts = (account: Records["account"]): Account[] =>
  [...account.values()].sort((a, b) => a.name.localeCompare(b.name));

// Unicode simple case folding matches the server's strings.EqualFold, including σ and ς.
export function accountsNamed(accounts: Iterable<Account>, name: string): Account[] {
  const trimmed = name.trim();
  const candidates = [...accounts].filter((a) => a.name.trim().length === trimmed.length);
  if (!candidates.length) return [];
  const literal = trimmed.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  const match = new RegExp(`^${literal}$`, "iu");
  return candidates.filter((a) => match.test(a.name.trim()));
}
