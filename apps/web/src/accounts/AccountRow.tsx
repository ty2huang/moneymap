import {
  balanceNote,
  creditUsed,
  institutionInitials,
} from "@moneymap/client/accounts/accountList";
import { ACCOUNT_TYPES, groupOf, isOwed } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";
import type { Balance } from "@moneymap/client/data/reports";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { institutionColor } from "@moneymap/client/look/people";
import type { CSSProperties } from "react";
import { Owner } from "../app/Owner";
import { Icon } from "../ui/Icon";

interface Props {
  account: Account;
  // Undefined until the server has worked it out.
  balance: Balance | undefined;
  home: Currency;
  onOpenMenu: (anchor: Element) => void;
}

export function AccountRow({ account: a, balance, home, onOpenMenu }: Props) {
  const { label } = ACCOUNT_TYPES[a.type];
  const added = fmtDate(a.startOn);
  const started = money(a.startBalance, a.currency);
  const isThisYear = a.startOn.slice(0, 4) === todayISO().slice(0, 4);
  const shortDate = isThisYear ? fmtDate(a.startOn, { month: "short", day: "numeric" }) : added;
  return (
    <tr className={a.disabledOn ? "is-disabled" : ""}>
      <td>
        <div className="acct-cell">
          <InstitutionBadge name={a.institution || a.name} />
          <div className="acct-text">
            <div className="acct-name">
              <span className="name-text">{a.name}</span>
              {a.disabledOn && (
                <span className="badge" title={`Since ${fmtDate(a.disabledOn)}`}>
                  Disabled
                </span>
              )}
              {a.currency !== home && <span className="badge badge-outline">{a.currency}</span>}
            </div>
            <div className="acct-sub">
              {a.institution || "No institution"}
              {a.last4 && ` · ••${a.last4}`}
              <span className="show-sm"> · {label}</span>
            </div>
            <div className="acct-sub show-sm">
              Was {started} on {shortDate}
            </div>
          </div>
        </div>
      </td>
      <td className="col-type hide-sm">{label}</td>
      <td className="hide-md">
        <Owner userId={a.ownerId} />
      </td>
      <td className="num hide-sm">
        {started}
        <div className="acct-sub">Added {added}</div>
      </td>
      <td className="num">
        <div className="balance">
          {balance === undefined ? "…" : money(balance.amount, a.currency)}
        </div>
        {balance !== undefined && <Details account={a} balance={balance} />}
        {balance?.home != null && a.currency !== home && (
          <div className="acct-sub">≈ {money(balance.home, home)}</div>
        )}
      </td>
      <td className="col-actions">
        <button
          type="button"
          className="icon-btn"
          data-menu-for={a.id}
          aria-label={`Actions for ${a.name}`}
          aria-haspopup="menu"
          onClick={(e) => onOpenMenu(e.currentTarget)}
        >
          <Icon name="more" />
        </button>
      </td>
    </tr>
  );
}

function Details({ account: a, balance }: { account: Account; balance: Balance }) {
  const used = creditUsed(a, balance);
  if (used) {
    return (
      <div className="util" title="Credit used">
        <span className="util-bar">
          <span style={{ width: `${Math.min(1, used.share) * 100}%` }} />
        </span>
        {Math.round(used.share * 100)}% of {used.limit}
      </div>
    );
  }
  const note = balanceNote(a, balance);
  if (!note) return null;
  if (isOwed(groupOf(a))) return <div className="acct-sub acct-loan">{note}</div>;
  return (
    <div className="acct-sub" title={`From share prices since ${fmtDate(a.startOn)}, before fees`}>
      {note}
    </div>
  );
}

const InstitutionBadge = ({ name }: { name: string }) => (
  <span
    className="inst-badge"
    style={{ "--av": institutionColor(name) } as CSSProperties}
    aria-hidden="true"
  >
    {institutionInitials(name)}
  </span>
);
