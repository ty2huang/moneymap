import type { Flow } from "@moneymap/client/data/model";
import type { Currency } from "@moneymap/client/lib/money";
import type { Months } from "@moneymap/client/lib/months";
import { type BarUnit, barsOf, segmentsOf, yearsIn } from "@moneymap/client/reports/breakdown";
import type { Period, Pivot, PivotRow } from "@moneymap/client/reports/pivot";
import { useKeptState } from "../app/useKeptState";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { setIsChartOpen, useIsChartOpen } from "./chartLook";
import { RankedBars } from "./RankedBars";
import { StackedBars } from "./StackedBars";

const FLOWS = [
  { value: "expense", label: "Expenses" },
  { value: "income", label: "Income" },
] as const;
const UNITS = [
  { value: "months", label: "Monthly" },
  { value: "years", label: "Yearly" },
] as const;

interface Props {
  // With all months and categories.
  sections: readonly PivotRow[];
  pivot: Pivot;
  months: Months;
  home: Currency;
  onOpen: (row: PivotRow, period: Period) => void;
}

// A single month is beside the table instead of above it, so it's always open.
export function BreakdownCard({ sections, pivot, months, home, onOpen }: Props) {
  const [flow, setFlow] = useKeptState<Flow>("report.chartFlow", "expense");
  const [unit, setUnit] = useKeptState<BarUnit>("report.chartUnit", "months");
  const canFold = months.length > 1;
  const isOpen = useIsChartOpen() || !canFold;
  const hasYears = yearsIn(months).length > 1;

  const isFlow = ({ id }: PivotRow) => id === flow;
  const segments = segmentsOf(flow, sections.find(isFlow), pivot.sections.find(isFlow));
  const bars = barsOf(months, hasYears ? unit : "months");
  const [only] = bars;
  const what = flow === "income" ? "Income" : "Expenses";

  return (
    <section
      className={`card breakdown ${isOpen ? "is-open" : ""}`}
      aria-label="Breakdown by category"
    >
      <header className="breakdown-head">
        <h2>
          {canFold ? (
            <button
              type="button"
              className="pivot-fold"
              aria-expanded={isOpen}
              onClick={() => setIsChartOpen(!isOpen)}
            >
              <Icon name="chevronRight" size={14} />
              Breakdown
            </button>
          ) : (
            "Breakdown"
          )}
        </h2>
        {isOpen && (
          <div className="breakdown-tools">
            {hasYears && (
              <Segmented
                label="A bar for each"
                name="breakdown-unit"
                options={UNITS}
                value={unit}
                onChange={setUnit}
              />
            )}
            <Segmented
              label="Break down"
              name="breakdown-flow"
              options={FLOWS}
              value={flow}
              onChange={setFlow}
            />
          </div>
        )}
      </header>
      {isOpen && !segments.length && (
        <p className="empty-inline">
          No {what.toLowerCase()} in {canFold ? "these months" : "this month"}.
        </p>
      )}
      {isOpen && only && segments.length > 0 && (
        <div className="breakdown-body">
          {bars.length > 1 ? (
            <StackedBars
              key={`${bars.length} ${only.id}`}
              what={what}
              segments={segments}
              bars={bars}
              home={home}
              onOpen={onOpen}
            />
          ) : (
            <RankedBars segments={segments} period={only} home={home} onOpen={onOpen} />
          )}
        </div>
      )}
    </section>
  );
}
