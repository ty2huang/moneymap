import type { Currency } from "@moneymap/client/lib/money";
import type { Months } from "@moneymap/client/lib/months";
import type { IconName } from "@moneymap/client/look/icons";
import {
  type BarUnit,
  barsOf,
  type Group,
  partsOf,
  segmentsOf,
  withoutOther,
  yearsIn,
} from "@moneymap/client/reports/breakdown";
import { amountIn, type Period, type Pivot, type PivotRow } from "@moneymap/client/reports/pivot";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useKeptState } from "../app/useKeptState";
import { focusIfLost } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { BreakdownLegend, type SegmentGroup } from "./BreakdownLegend";
import { setIsChartOpen, useIsChartOpen } from "./chartLook";
import { RankedBars } from "./RankedBars";
import { type Stack, StackedBars } from "./StackedBars";

type Shown = "both" | "income" | "expense";
type View = "time" | "category";

const SHOWN = [
  { value: "both", label: "Both" },
  { value: "income", label: "Income" },
  { value: "expense", label: "Expenses" },
] as const;
const UNITS = [
  { value: "months", label: "Monthly" },
  { value: "years", label: "Yearly" },
] as const;
const VIEWS = [
  { value: "time", label: "Over time", icon: "bars" },
  { value: "category", label: "By category", icon: "list" },
] as const satisfies { value: View; label: string; icon: IconName }[];

interface Props {
  // With all months and categories.
  sections: readonly PivotRow[];
  pivot: Pivot;
  months: Months;
  home: Currency;
  onOpen: (row: PivotRow, period: Period) => void;
}

const named = (rows: readonly PivotRow[] | undefined, id: string) =>
  rows?.find((row) => row.id === id);

const GROUPS: Record<Shown, readonly Group[]> = {
  // With what else accounts paid, because that's part of the net too.
  both: ["income", "expense", "accounts"],
  income: ["income"],
  expense: ["expense"],
};

const NOTHING: Record<Shown, string> = {
  both: "income or expenses",
  income: "income",
  expense: "expenses",
};

export function BreakdownCard({ sections, pivot, months, home, onOpen }: Props) {
  const [shown, setShown] = useKeptState<Shown>("report.chartShown", "both");
  const [view, setView] = useKeptState<View>("report.chartView", "time");
  const [unit, setUnit] = useKeptState<BarUnit>("report.chartUnit", "months");
  // The category that's on its own, and the last one that was.
  const [onlyId, setOnlyId] = useKeptState<string | null>("report.chartOnly", null);
  const [lastId, setLastId] = useState<string | null>(null);
  const foldRef = useRef<HTMLButtonElement>(null);
  const isOpen = useIsChartOpen();
  const hasYears = yearsIn(months).length > 1;

  const groupOf = (id: Group): SegmentGroup => {
    const everything = named(sections, id);
    const segments = segmentsOf(id, everything, named(pivot.sections, id));
    return { id, label: everything?.label ?? "", segments };
  };
  const only = onlyId === null ? null : findOnly(onlyId);
  const groups = only ? [only.group] : GROUPS[shown].map(groupOf);
  const filled = groups.filter(({ segments }) => segments.length);

  // Also when it has nothing in these months. Null if this report doesn't have it.
  function findOnly(id: string) {
    const section = sections.find(({ rows }) => named(rows, id));
    const everything = named(section?.rows, id);
    if (!section || !everything) return null;
    const group = groupOf(section.id as Group);
    const own = named(named(pivot.sections, section.id)?.rows, id);
    const by = group.id === "accounts" ? "by account" : "by subcategory";
    const { label } = everything;
    const color = withoutOther(group.segments).find(({ row }) => row.id === id)?.color;
    return {
      label,
      color,
      by: own?.rows.length ? by : null,
      group: { ...group, label, segments: partsOf(group.id, everything, own, color) },
    };
  }
  function choose(id: string) {
    setOnlyId(id);
    setLastId(id);
  }
  function showAll() {
    flushSync(() => setOnlyId(null));
    // The one that was on its own may have no button now, such as one that's in "Other".
    focusIfLost(foldRef.current);
  }
  function stacksOf(): Stack[] {
    if (only) return [{ label: only.label, segments: only.group.segments }];
    const [first, ...others] = groups;
    if (!first || !others.length) return groups;
    const out = others.filter(({ id, segments }) => id === "expense" || segments.length);
    const label = out.map(({ label }, i) => (i ? label.toLowerCase() : label)).join(", ");
    return [first, { label, segments: out.flatMap(({ segments }) => segments) }];
  }

  const bars = barsOf(months, hasYears ? unit : "months");
  const [first] = bars;
  const all: Period = { id: "all", label: "", months };
  const what = only?.label ?? NOTHING[shown];

  return (
    <section
      className={`card breakdown ${isOpen ? "is-open" : ""}`}
      aria-label="Breakdown by category"
    >
      <header className="breakdown-head">
        <h2>
          <button
            type="button"
            className="pivot-fold"
            ref={foldRef}
            aria-expanded={isOpen}
            onClick={() => setIsChartOpen(!isOpen)}
          >
            <Icon name="chevronRight" size={14} />
            Breakdown
          </button>
        </h2>
        {isOpen && (
          <div className="breakdown-tools">
            {!only && (
              <Segmented
                label="In the chart"
                name="breakdown-shown"
                options={SHOWN}
                value={shown}
                onChange={setShown}
              />
            )}
            {view === "time" && hasYears && (
              <Segmented
                label="Bars for each"
                name="breakdown-unit"
                options={UNITS}
                value={unit}
                onChange={setUnit}
              />
            )}
            <Segmented
              label="Kind of chart"
              name="breakdown-view"
              options={VIEWS}
              value={view}
              onChange={setView}
            />
          </div>
        )}
      </header>
      {isOpen && (
        <div className="breakdown-body">
          {only && (
            <div className="breakdown-only">
              <span className="swatch" style={{ background: only.color }} />
              <span>
                <strong>{only.label}</strong>{" "}
                {[view === "time" && "over time", only.by].filter(Boolean).join(", ")}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                ref={focusIfLost}
                onClick={showAll}
              >
                <Icon name="x" size={14} />
                Show all categories
              </button>
            </div>
          )}
          {!filled.length && (
            <p className="empty-inline">
              No {what} in {months.length > 1 ? "these months" : "this month"}.
            </p>
          )}
          {filled.length > 0 && view === "time" && (
            <>
              <BreakdownLegend
                groups={filled}
                lastId={lastId}
                onChoose={only ? undefined : choose}
              />
              <StackedBars
                key={`${only?.label ?? shown} ${bars.length} ${first?.id}`}
                stacks={stacksOf()}
                bars={bars}
                home={home}
                onOpen={onOpen}
              />
            </>
          )}
          {filled.length > 0 && view === "category" && (
            <RankedBars
              groups={filled}
              period={all}
              home={home}
              net={!only && shown === "both" ? amountIn(pivot.net, all) : null}
              lastId={lastId}
              onOpen={onOpen}
              onChoose={only ? undefined : choose}
              onTrend={
                only
                  ? undefined
                  : (id) => {
                      choose(id);
                      setView("time");
                    }
              }
            />
          )}
        </div>
      )}
    </section>
  );
}
