import type { NetWorth } from "@moneymap/client/data/reports";
import { startFor } from "@moneymap/client/data/startDate";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { monthYearText } from "@moneymap/client/lib/months";
import { wholeText } from "@moneymap/client/overview/summary";
import { lineOf, type Trend, trendOf } from "@moneymap/client/overview/trend";
import type { CSSProperties } from "react";
import { useSettings, useToday } from "../app/household";
import { Icon } from "../ui/Icon";
import { OverviewCard } from "./OverviewCard";

interface Props {
  // Both are undefined until the server has worked them out.
  worth: number | undefined;
  netWorth: NetWorth | undefined;
  home: Currency;
}

export function NetWorthCard({ worth, netWorth, home }: Props) {
  const today = useToday();
  const startFrom = startFor(useSettings(), "netWorth");
  const trend = netWorth && trendOf(netWorth, startFrom, today);
  const amount = wholeText(worth, home);
  return (
    <OverviewCard
      title="Net worth"
      className="is-worth"
      more={{ label: "See over time", page: "netWorth" }}
    >
      <div className="worth">
        <div className="worth-now">
          <div className="worth-amount" style={{ "--length": amount.length } as CSSProperties}>
            {amount}
          </div>
          {trend && <Change trend={trend} home={home} />}
        </div>
        {trend && <TrendLine trend={trend} />}
      </div>
    </OverviewCard>
  );
}

function Change({ trend: { change, since }, home }: { trend: Trend; home: Currency }) {
  const isDown = change < 0;
  return (
    <div className={`worth-change ${change ? (isDown ? "is-down" : "is-up") : ""}`}>
      {change !== 0 && (
        <>
          <Icon name={isDown ? "arrowDown" : "arrowUp"} size={16} />
          <span className="sr-only">{isDown ? "Down" : "Up"}</span>
        </>
      )}
      <span>
        {change ? money(Math.abs(change), home, { whole: true }) : "No change"} since{" "}
        {fmtDate(since)}
      </span>
    </div>
  );
}

const SIZE = 100;

// The amounts beside it say the same, so screen readers skip it.
function TrendLine({ trend: { points, since } }: { trend: Trend }) {
  const line = lineOf(points, { width: SIZE, top: 8, bottom: 80 });
  const [, now] = line.at(-1) ?? [0, 0];
  const path = line.map((point, i) => `${i ? "L" : "M"}${point.join(" ")}`).join("");
  return (
    <div className="worth-trend" aria-hidden="true">
      <div className="worth-plot">
        {/* Stretches to the card's width, so only what has no shape of its own can be in it. */}
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} preserveAspectRatio="none" aria-hidden="true">
          <path className="worth-area" d={`${path}V${SIZE}H0Z`} />
          <path className="worth-line" d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="worth-today" style={{ top: `${now}%` }} />
      </div>
      <div className="worth-dates">
        <span>{monthYearText(since.slice(0, 7))}</span>
        <span>Today</span>
      </div>
    </div>
  );
}
