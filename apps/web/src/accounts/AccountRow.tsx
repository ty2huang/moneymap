import type { CSSProperties } from "react";
import { pickColor } from "../app/Avatar";
import { Owner } from "../app/Owner";
import { ACCOUNT_TYPES, groupOf, isOwed } from "../data/accounts";
import type { Account } from "../data/model";
import type { Balance } from "../data/reports";
import { fmtDate, todayISO } from "../lib/dates";
import { type Currency, money } from "../lib/money";
import { Icon } from "../ui/Icon";
import { percentText } from "./accountFields";

const BADGE_COLORS = [
  "#0f766e",
  "#c2410c",
  "#1d4ed8",
  "#7c3aed",
  "#be185d",
  "#4d7c0f",
  "#a16207",
  "#0369a1",
  "#b42318",
];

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
  if (a.type === "creditCard" && a.creditLimit) {
    const used = Math.max(0, balance.amount / a.creditLimit);
    return (
      <div className="util" title="Credit used">
        <span className="util-bar">
          <span style={{ width: `${Math.min(1, used) * 100}%` }} />
        </span>
        {Math.round(used * 100)}% of {money(a.creditLimit, a.currency, { whole: true })}
      </div>
    );
  }
  if (!isOwed(groupOf(a))) {
    // Less than half a dollar would show as $0.
    return Math.abs(balance.growth) >= 50 ? (
      <div
        className="acct-sub"
        title={`From share prices since ${fmtDate(a.startOn)}, before fees`}
      >
        {money(Math.abs(balance.growth), a.currency, { whole: true })}{" "}
        {balance.growth > 0 ? "gain" : "loss"}
      </div>
    ) : null;
  }
  const repaid = a.startBalance - balance.amount;
  const details = [
    a.interestRate !== null ? `${percentText(a.interestRate)}%` : "",
    repaid > 0 ? `${money(repaid, a.currency, { whole: true })} paid down` : "",
  ].filter(Boolean);
  return details.length ? <div className="acct-sub acct-loan">{details.join(" · ")}</div> : null;
}

function InstitutionBadge({ name }: { name: string }) {
  const [first = "", second = ""] = name.trim().split(/\s+/);
  const text = /^[A-Z]{2,4}$/.test(first) ? first : first.charAt(0) + second.charAt(0);
  return (
    <span
      className="inst-badge"
      style={{ "--av": pickColor(BADGE_COLORS, name) } as CSSProperties}
      aria-hidden="true"
    >
      {text.toUpperCase()}
    </span>
  );
}
