import { fetchNetWorth } from "@moneymap/client/data/reports";
import { type Currency, money, wholeChange } from "@moneymap/client/lib/money";
import type { ReactNode } from "react";
import { useHomeCurrency, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useReport } from "../app/useReport";
import { Timeline } from "../sheet/Timeline";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Stat } from "../ui/Stat";
import { FIGURES, type Point, pointsIn } from "./netWorth";
import { TrendChart } from "./TrendChart";
import { useTimeline } from "./useTimeline";
import { inSentence, Waterfall } from "./Waterfall";

export function NetWorthPage() {
  const home = useHomeCurrency();
  const report = useReport(["netWorth"], fetchNetWorth);
  const all = report?.points ?? [];
  const timeline = useTimeline(
    "netWorth",
    all.map(({ date }) => date),
  );
  const points = pointsIn(all, timeline.chosen);
  const [first, last] = [points[0], points.at(-1)];
  const hasChange = points.length > 1;
  const today = all.at(-1);
  const hasRecords = useHouseholdState(
    ({ records }) => !!(records.account.size + records.asset.size),
  );

  return (
    <>
      <PageHeader
        title="Net worth"
        subtitle="What you own and owe, at the end of each month."
        canEdit
      />
      {report && <LeftOut currencies={report.leftOut} what="Accounts" />}
      {!report && (
        <p className="card empty-inline" role="status">
          Adding it up…
        </p>
      )}
      {all.length === 1 && today && hasRecords && (
        <div className="stats nw-stats">
          <Figures from={null} to={today} home={home} />
        </div>
      )}
      {report && all.length < 2 && (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="lineChart" size={22} />
          </div>
          <h2>Nothing to chart yet</h2>
          <p>Net worth is charted here month by month, from next month on.</p>
        </div>
      )}
      {all.length > 1 && (
        <>
          <section className="card time-card" aria-label="Months shown">
            <Timeline {...timeline} />
          </section>
          {first && last && (
            <div className="stats nw-stats">
              <Figures from={hasChange ? first : null} to={last} home={home} />
            </div>
          )}
          <Chart
            title="Net worth, investments & cash"
            subtitle="At the end of each month, and today"
          >
            {hasChange ? <TrendChart points={points} home={home} /> : <TooFew />}
          </Chart>
          <Chart
            title="What changed your net worth"
            subtitle={
              first && last && hasChange ? `From ${inSentence(first)} to ${inSentence(last)}` : ""
            }
          >
            {first && last && hasChange ? (
              <Waterfall from={first} to={last} home={home} />
            ) : (
              <TooFew />
            )}
          </Chart>
        </>
      )}
    </>
  );
}

function Figures({ from, to, home }: { from: Point | null; to: Point; home: Currency }) {
  return FIGURES.map(({ label, of }, i) => (
    <Stat
      key={label}
      label={label}
      isPrimary={i === 0}
      value={money(of(to.totals), home, { whole: true })}
      note={
        from && (
          <>
            {wholeChange(of(to.totals) - of(from.totals), home)}
            <br />
            since <span className="nw-since">{inSentence(from)}</span>
          </>
        )
      }
    />
  ));
}

const Chart = (props: { title: string; subtitle: string; children: ReactNode }) => (
  <section className="card nw-card">
    <header className="card-header">
      <div>
        <h2>{props.title}</h2>
        <p>{props.subtitle}</p>
      </div>
    </header>
    <div className="card-body">{props.children}</div>
  </section>
);

const TooFew = () => <p className="nw-few">Choose more than one month to see how it changed.</p>;
