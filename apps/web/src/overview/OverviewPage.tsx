import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Avatar } from "../app/Avatar";
import { useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances, useReport } from "../app/useReport";
import { makeBook } from "../categories/book";
import { PLANS } from "../data/plans";
import {
  fetchActivity,
  fetchHoldings,
  fetchIncomeExpenses,
  fetchNetWorth,
  fetchRooms,
} from "../data/reports";
import { owedOf, ownedOf } from "../data/totals";
import { todayISO } from "../lib/dates";
import { type Currency, money } from "../lib/money";
import { NetWorthChart } from "../reports/NetWorthPage";
import { isInRange } from "../reports/range";
import { type Line, makeStatement } from "../reports/statement";
import { monthYearText } from "../sheet/months";
import { Icon } from "../ui/Icon";
import { Stat } from "../ui/Stat";
import { activityText, agoText } from "./activity";

const RECENT = 8;
const MOST_CATEGORIES = 6;

export function OverviewPage() {
  const { me } = useHousehold();
  const hasAccounts = useHouseholdState((s) => s.records.account.size > 0);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHomeCurrency();
  const totals = useBalances()?.totals;
  const netWorth = useReport(["netWorth"], fetchNetWorth);
  const month = todayISO().slice(0, 7);

  if (!hasAccounts) {
    return (
      <>
        <PageHeader title={`Welcome, ${me.name.split(" ")[0]}`} subtitle="" canEdit={canEdit}>
          {null}
        </PageHeader>
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="wallet" size={22} />
          </div>
          <h2>Start with your accounts</h2>
          <p>
            Add the accounts and cards you use, with what’s in them today. Then add what you spend
            and earn.
          </p>
          {canEdit && (
            <Link to="/accounts" className="btn btn-primary">
              Go to Accounts
            </Link>
          )}
        </div>
      </>
    );
  }

  const text = (cents: number | undefined) => (cents === undefined ? "…" : money(cents, home));
  const points = (netWorth?.points ?? []).filter(({ date }) =>
    isInRange(date.slice(0, 7), "last-12"),
  );
  // Without a rate for every account, this leaves out the ones without.
  const now = totals ?? netWorth?.points.at(-1)?.totals;
  return (
    <>
      <PageHeader title="Overview" subtitle="Where your household stands today." canEdit={canEdit}>
        {null}
      </PageHeader>
      <div className="stats">
        <Stat
          label="Owned"
          icon="home"
          value={text(now && ownedOf(now))}
          note="Cash, investments and assets"
        />
        <Stat
          label="Owed"
          icon="percent"
          value={text(now && owedOf(now))}
          note="Credit cards and loans"
        />
        <Stat
          label="Net worth"
          icon="lineChart"
          value={text(now?.netWorth)}
          note={
            netWorth?.leftOut.length
              ? `Without accounts in ${netWorth.leftOut.join(" and ")}`
              : "What you own minus what you owe"
          }
        />
      </div>
      <ToSort />
      <div className="overview">
        <div>
          {points.length > 1 && (
            <Card title="Net worth" to="/net-worth" link="See all months">
              <NetWorthChart points={points} home={home} />
            </Card>
          )}
          <ThisMonth month={month} home={home} />
        </div>
        <Activity />
      </div>
    </>
  );
}

interface CardProps {
  title: string;
  to?: LinkProps["to"];
  link?: string;
  children: ReactNode;
}

const Card = ({ title, to, link, children }: CardProps) => (
  <section className="card overview-card">
    <header>
      <h2>{title}</h2>
      {to && <Link to={to}>{link}</Link>}
    </header>
    {children}
  </section>
);

function ThisMonth({ month, home }: { month: string; home: Currency }) {
  const category = useHouseholdState((s) => s.records.category);
  const account = useHouseholdState((s) => s.records.account);
  const report = useReport(["incomeExpenses", "net"], (c) => fetchIncomeExpenses(c, "net"));
  if (!report) return null;
  const { income, spent, net, sections } = makeStatement(report.cells, {
    mode: "net",
    months: [month],
    isYearly: false,
    book: makeBook(category, "default"),
    accounts: account,
    hiddenIds: new Set(),
  });
  const most: Line[] = sections
    .filter((x) => x.section !== "income")
    // Fees and interest are one line each, not one for each account.
    .flatMap((x) => (x.section === "expenses" ? x.parts : [x]))
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total);
  const shown = most.slice(0, MOST_CATEGORIES);
  const others = most.slice(MOST_CATEGORIES).reduce((sum, x) => sum + x.total, 0);
  const bars = [
    ...shown.map(({ id, label, total }) => ({ id, label, total })),
    ...(others ? [{ id: "others", label: "Everything else", total: others }] : []),
  ];
  const longest = Math.max(...bars.map((x) => x.total));
  return (
    <Card title={monthYearText(month, "long")} to="/income-expenses" link="See the report">
      <dl className="month-totals">
        {[income, spent, net].map(({ id, label, total }) => (
          <div key={id}>
            <dt>{label}</dt>
            <dd>{money(total, home)}</dd>
          </div>
        ))}
      </dl>
      {bars.length ? (
        <ul className="month-bars" aria-label="Spent by category">
          {bars.map(({ id, label, total }) => (
            <li key={id}>
              <span>{label}</span>
              <span className="month-bar">
                <i style={{ width: `${(total / longest) * 100}%` }} />
              </span>
              <span>{money(total, home)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing spent yet this month.</p>
      )}
    </Card>
  );
}

function ToSort() {
  const { people } = useHousehold();
  const transactions = useHouseholdState((s) => s.records.transaction);
  const accounts = useHouseholdState((s) => s.records.account);
  const holdings = useReport(["holdings"], fetchHoldings)?.filter(
    (h) => !accounts.get(h.accountId)?.disabledOn,
  );
  const rooms = useReport(["rooms"], fetchRooms);
  const uncategorized = [...transactions.values()].filter((t) => !t.categoryId).length;
  const missing = new Set(holdings?.filter((h) => h.isMissingTrades).map((h) => h.symbol));
  const unpriced = new Set(holdings?.filter((h) => h.price === null).map((h) => h.symbol));
  const over = (rooms?.people ?? []).filter((r) => r.now && r.now.left < 0);
  const nameOf = (userId: string) =>
    people.find((p) => p.userId === userId)?.name.split(" ")[0] ?? "Someone";

  const items: { to: LinkProps["to"]; text: string }[] = [
    ...over.map(({ plan, userId }) => ({
      to: "/contribution-limits" as const,
      text: `${nameOf(userId)} is over the ${PLANS[plan].label} limit`,
    })),
    ...(missing.size
      ? [
          {
            to: "/holdings" as const,
            text: `More ${[...missing].join(", ")} sold than bought. A purchase is missing.`,
          },
        ]
      : []),
    ...(unpriced.size
      ? [{ to: "/holdings" as const, text: `No price yet for ${[...unpriced].join(", ")}` }]
      : []),
    ...(uncategorized
      ? [
          {
            to: "/transactions" as const,
            text: `${uncategorized} transaction${uncategorized === 1 ? "" : "s"} without a category`,
          },
        ]
      : []),
  ];
  if (!items.length) return null;
  return (
    <ul className="card to-sort" aria-label="To sort out">
      {items.map(({ to, text }) => (
        <li key={text}>
          <Link to={to}>
            <Icon name="alert" size={16} />
            <span>{text}</span>
            <Icon name="chevronRight" size={16} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Activity() {
  const { people } = useHousehold();
  const items = useReport(["activity", RECENT], (c) => fetchActivity(c, RECENT));
  if (!items) return null;
  return (
    <Card title="Recent changes">
      {items.length ? (
        <ul className="activity">
          {items.map((item) => {
            const person = people.find((p) => p.userId === item.userId);
            return (
              <li key={`${item.at.getTime()} ${item.action} ${item.recordType} ${item.name}`}>
                {person ? <Avatar person={person} /> : <span className="avatar">?</span>}
                <span>
                  <strong>{person?.name.split(" ")[0] ?? "Someone"}</strong> {activityText(item)}
                  <small>{agoText(item.at)}</small>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Nothing has changed yet.</p>
      )}
    </Card>
  );
}
