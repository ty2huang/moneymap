import { ACCOUNT_GROUPS, groupOf } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";
import type { Option } from "../ui/Sheet";
import { AccountBadge } from "./AccountBadge";

interface Which {
  // Those that are listed even if they're disabled.
  keep?: readonly (string | null)[];
  withDisabled?: boolean;
}

// By group.
export const accountOptions = (
  accounts: readonly Account[],
  { keep = [], withDisabled = false }: Which = {},
): Option[] =>
  ACCOUNT_GROUPS.flatMap(({ group, label }) =>
    accounts
      .filter((a) => groupOf(a) === group && (withDisabled || !a.disabledOn || keep.includes(a.id)))
      .map((account) => ({
        key: account.id,
        label: account.name,
        image: <AccountBadge account={account} size={34} />,
        group: label,
      })),
  );
