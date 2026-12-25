import { ACCOUNT_GROUPS, ACCOUNT_TYPES } from "@moneymap/client/data/accounts";
import type { AccountType } from "@moneymap/client/data/model";
import type { Option } from "../ui/Sheet";

const TYPES = Object.entries(ACCOUNT_TYPES) as [AccountType, (typeof ACCOUNT_TYPES)[AccountType]][];

export const typeOptions: Option<AccountType>[] = ACCOUNT_GROUPS.flatMap(({ group, label }) =>
  TYPES.filter(([, type]) => type.group === group).map(([key, type]) => ({
    key,
    label: type.label,
    group: label,
  })),
);
