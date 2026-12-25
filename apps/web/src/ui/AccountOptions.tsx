import { ACCOUNT_GROUPS, groupOf } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";

interface Props {
  accounts: readonly Account[];
  // Listed even if they're disabled.
  keep?: readonly (string | null)[];
}

// The options of a select, by group.
export const AccountOptions = ({ accounts, keep = [] }: Props) =>
  ACCOUNT_GROUPS.map(({ group, label }) => {
    const listed = accounts.filter(
      (a) => groupOf(a) === group && (!a.disabledOn || keep.includes(a.id)),
    );
    if (!listed.length) return null;
    return (
      <optgroup key={group} label={label}>
        {listed.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </optgroup>
    );
  });
