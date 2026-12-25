import { groupOf, isOwed } from "@moneymap/client/data/accounts";
import { fetchActivity, fetchNetWorth } from "@moneymap/client/data/reports";
import { owedOf, ownedOf } from "@moneymap/client/data/totals";
import { ago } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import { activityText } from "@moneymap/client/overview/activity";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { AddAccount } from "../accounts/AddAccount";
import { Avatar } from "../app/Avatar";
import { useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances, useReport } from "../app/useReport";
import { AddAsset } from "../assets/AddAsset";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Stat } from "../ui/Stat";
import { Breakdown } from "./Breakdown";
import { ToSort } from "./ToSort";

const RECENT = 6;

function greeting(hour = new Date().getHours()) {
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function OverviewPage() {
  const { me, name = "your household" } = useHousehold();
  const { account, asset } = useHouseholdState((s) => s.records);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHomeCurrency();
  const balances = useBalances();
  const netWorth = useReport(["netWorth"], fetchNetWorth);
  const [adding, setAdding] = useState<"account" | "asset" | null>(null);

  // Without an exchange rate for every account, net worth leaves out the ones without.
  const totals = balances && (balances.totals ?? netWorth?.points.at(-1)?.totals);
  const leftOut = balances && !balances.totals ? (netWorth?.leftOut ?? []) : [];
  const whole = (cents: number | undefined) =>
    cents === undefined ? "…" : money(cents, home, { whole: true });
  const accounts = [...account.values()].filter((a) => !a.disabledOn);
  const owedCount = accounts.filter((a) => isOwed(groupOf(a))).length;
  const assetCount = [...asset.values()].filter((a) => !a.soldOn).length;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${me.name.split(" ")[0]}`}
        subtitle={`Here’s where ${name} stands today.`}
        canEdit={canEdit}
        stackActions
      >
        <button type="button" className="btn btn-secondary" onClick={() => setAdding("asset")}>
          <Icon name="plus" size={16} /> Add asset
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setAdding("account")}>
          <Icon name="plus" size={16} /> Add account
        </button>
      </PageHeader>
      <LeftOut currencies={leftOut} what="Accounts" />
      <div className="stats">
        <Stat
          label="Net worth"
          isPrimary
          value={whole(totals?.netWorth)}
          note="What you own minus what you owe"
        />
        <Stat
          label="Total assets"
          value={whole(totals && ownedOf(totals))}
          note={`${counted(accounts.length - owedCount, "account", "accounts")} · ${counted(assetCount, "asset", "assets")}`}
        />
        <Stat
          label="Total liabilities"
          value={whole(totals && owedOf(totals))}
          note={counted(owedCount, "card or loan", "cards & loans")}
        />
        <Stat label="Cash available" value={whole(totals?.cash)} note="Chequing, savings & cash" />
      </div>
      <ToSort />
      <section className="card overview-breakdown">
        <header className="card-header">
          <div>
            <h2>Net worth breakdown</h2>
            <p>Active accounts and assets, at their latest balances and values</p>
          </div>
        </header>
        <div className="card-body">{totals && <Breakdown totals={totals} home={home} />}</div>
        <footer className="card-footnote">
          <Icon name="lineChart" size={16} />
          <Link to="/net-worth">See how it has changed over time</Link>
        </footer>
      </section>
      <Activity household={name} />
      {adding === "account" && <AddAccount onClose={() => setAdding(null)} />}
      {adding === "asset" && <AddAsset onClose={() => setAdding(null)} />}
    </>
  );
}

function Activity({ household }: { household: string }) {
  const { people } = useHousehold();
  const items = useReport(["activity", RECENT], (c) => fetchActivity(c, RECENT));
  return (
    <section className="card">
      <header className="card-header">
        <div>
          <h2>Recent activity</h2>
          <p>Changes made by anyone in {household}</p>
        </div>
      </header>
      {items?.length === 0 && <p className="pad-empty">Nothing yet.</p>}
      <ul className="list">
        {items?.map((item) => {
          const person = people.find((p) => p.userId === item.userId);
          return (
            <li
              key={`${item.at.getTime()} ${item.action} ${item.recordType} ${item.name}`}
              className="list-row"
            >
              {person ? (
                <Avatar person={person} size={28} />
              ) : (
                <span className="avatar" style={{ width: 28, height: 28 }}>
                  ?
                </span>
              )}
              <div className="activity-text">
                <strong>{person?.name ?? "Someone"}</strong> {activityText(item)}
              </div>
              <span className="activity-time">{ago(item.at)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
