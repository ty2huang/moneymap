import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { flowsOfMonth } from "@moneymap/client/overview/month";
import { amountText } from "@moneymap/client/overview/summary";
import { useToday } from "../app/household";
import { useSections } from "../reports/useSections";
import { LeftOut } from "../ui/LeftOut";
import { OverviewCard } from "./OverviewCard";

interface Props {
  home: Currency;
  // Those that the page already says are left out.
  leftOut: readonly Currency[];
}

export function MonthCard({ home, leftOut }: Props) {
  const { report, sections, hidden } = useSections("net");
  const today = useToday();
  const flows = report && flowsOfMonth(sections, hidden, today.slice(0, 7));
  const { cameIn = 0, wentOut = 0 } = flows ?? {};
  const most = Math.max(cameIn, wentOut);
  const widthOf = (cents: number) => `${most > 0 ? Math.max(0, cents / most) * 100 : 0}%`;
  return (
    <OverviewCard
      title={fmtDate(today, { month: "long" })}
      className="is-month"
      more={{ label: "Income & expenses", page: "incomeExpenses" }}
    >
      <dl className="month-flows">
        <div>
          <dt>
            <span className="swatch is-in" /> Came in
          </dt>
          <dd>{amountText(flows?.cameIn, home)}</dd>
        </div>
        <div>
          <dt>
            <span className="swatch is-out" /> Went out
          </dt>
          <dd>{amountText(flows?.wentOut, home)}</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd>{flows ? money(flows.net, home, { signed: true }) : "…"}</dd>
        </div>
      </dl>
      <div className="month-bars" aria-hidden="true">
        <span className="is-in" style={{ width: widthOf(cameIn) }} />
        <span className="is-out" style={{ width: widthOf(wentOut) }} />
      </div>
      {report && (
        <LeftOut
          currencies={report.leftOut.filter((currency) => !leftOut.includes(currency))}
          what="Some amounts of this or other months"
        />
      )}
    </OverviewCard>
  );
}
