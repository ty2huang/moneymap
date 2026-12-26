import { groupOf } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";
import { accountOptions } from "../accounts/options";
import type { Option } from "../ui/Sheet";

const NONE: Option = { key: "", label: "None" };

const isLoan = (a: Account) => groupOf(a) === "loan";

export const hasLoans = (accounts: Iterable<Account>) =>
  [...accounts].some((a) => isLoan(a) && !a.disabledOn);

export const loanOptions = (accounts: Iterable<Account>, loanId: string | null): Option[] => [
  NONE,
  ...accountOptions([...accounts].filter(isLoan), { keep: [loanId] }),
];
