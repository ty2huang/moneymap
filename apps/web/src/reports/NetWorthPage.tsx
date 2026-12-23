import { useState } from "react";
import { startFor, useHomeCurrency, useSettings } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useReport } from "../app/useReport";
import { fetchNetWorth, type NetWorth, type Totals } from "../data/reports";
import { assetsOf, owedOf, ownedOf } from "../data/totals";
import { fmtDate, todayISO } from "../lib/dates";
import { type Currency, money } from "../lib/money";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Stat } from "../ui/Stat";
import { LineChart } from "./LineChart";
import { RangeSelect } from "./RangeSelect";
import { ALL, isInRange, type Range } from "./range";

type Point = NetWorth["points"][number];

const nameOfPoint = (date: string) =>
  date === todayISO() ? "Today" : fmtDate(date, { month: "short", year: "numeric" });

export function NetWorthChart({ points, home }: { points: Point[]; home: Currency }) {
  return (
    <LineChart
      label="Net worth at the end of each month"
      home={home}
      months={points.map(({ date }) => date.slice(0, 7))}
      values={points.map(({ totals }) => totals.netWorth)}
      readoutOf={(i) => {
        const point = points[i];
        if (!point) return { title: "", rows: [] };
        const { date, totals } = point;
        return {
          title: date === todayISO() ? "Today" : fmtDate(date),
          rows: [
            {
              label: "Net worth",
              value: money(totals.netWorth, home),
              color: "var(--chart-income)",
            },
            { label: "Owned", value: money(ownedOf(totals), home) },
            { label: "Owed", value: money(owedOf(totals), home) },
          ],
        };
      }}
    />
  );
}

export function NetWorthPage() {
  const settings = useSettings();
  const home = useHomeCurrency();
  const [chosenRange, setRange] = useState<Range | null>(null);
  const report = useReport(["netWorth"], fetchNetWorth);
  const range = chosenRange ?? startFor(settings, "netWorth") ?? ALL;
  const points = (report?.points ?? []).filter(({ date }) => isInRange(date.slice(0, 7), range));
  const first = points[0]?.totals;
  const last = points.at(-1)?.totals;
  const text = (of: (totals: Totals) => number) => (last ? money(of(last), home) : "…");
  const change = first && last ? last.netWorth - first.netWorth : 0;
  const start = points[0]?.date ?? "";

  return (
    <>
      <PageHeader
        title="Net worth"
        subtitle="Everything you own minus everything you owe, at the end of each month."
        canEdit
      >
        {null}
      </PageHeader>
      <div className="toolbar report-toolbar">
        <RangeSelect
          first={report?.points[0]?.date.slice(0, 7)}
          range={range}
          onChange={setRange}
        />
      </div>
      {report && <LeftOut currencies={report.leftOut} what="Accounts" />}
      <div className="stats">
        <Stat label="Owned" icon="home" value={text(ownedOf)} note="Cash, investments and assets" />
        <Stat label="Owed" icon="percent" value={text(owedOf)} note="Credit cards and loans" />
        <Stat
          label={last && points.at(-1)?.date !== todayISO() ? "Net worth then" : "Net worth"}
          icon="lineChart"
          value={text((t) => t.netWorth)}
          note={
            points.length > 1
              ? `${money(change, home, { signed: true })} since ${fmtDate(start)}`
              : "Changes show here from next month"
          }
        />
      </div>
      {report && points.length > 1 && (
        <section className="card chart-card">
          <NetWorthChart points={points} home={home} />
        </section>
      )}
      {points.length > 0 && <Months points={points} home={home} />}
      {report && points.length === 0 && (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="lineChart" size={22} />
          </div>
          <h2>Nothing to show for these dates</h2>
          <p>Choose other dates, or add your accounts and assets.</p>
        </div>
      )}
    </>
  );
}

function Months({ points, home }: { points: Point[]; home: Currency }) {
  const newestFirst = points.map((point, i) => ({ ...point, before: points[i - 1] })).reverse();
  const columns: { label: string; of: (totals: Totals) => number; isOwed?: boolean }[] = [
    { label: "Cash", of: (t) => t.cash },
    { label: "Investments", of: (t) => t.investments },
    { label: "Assets", of: assetsOf },
    { label: "Credit cards", of: (t) => t.creditCards, isOwed: true },
    { label: "Loans", of: (t) => t.loans, isOwed: true },
  ];
  return (
    <div className="card table-card">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: so that arrow keys can scroll it */}
      <section className="table-wrap report-wrap" aria-label="Net worth by month" tabIndex={0}>
        <table className="table report-table">
          <thead>
            <tr>
              <th scope="col">End of</th>
              <th scope="col" className="num report-total">
                Net worth
              </th>
              <th scope="col" className="num">
                Change
              </th>
              {columns.map(({ label }) => (
                <th key={label} scope="col" className="num">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {newestFirst.map(({ date, totals, before }) => {
              const change = before && totals.netWorth - before.totals.netWorth;
              return (
                <tr key={date}>
                  <th scope="row">{nameOfPoint(date)}</th>
                  <td className="num report-total">{money(totals.netWorth, home)}</td>
                  <td className={`num ${change && change < 0 ? "is-loss" : change ? "is-in" : ""}`}>
                    {change === undefined ? "" : money(change, home, { signed: true })}
                  </td>
                  {columns.map(({ label, of, isOwed }) => {
                    const cents = isOwed ? -of(totals) : of(totals);
                    return (
                      <td key={label} className="num">
                        {cents ? money(cents, home) : <span className="muted">—</span>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
