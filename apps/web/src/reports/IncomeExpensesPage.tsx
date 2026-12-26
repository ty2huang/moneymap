import { makeBook, sortInUse } from "@moneymap/client/categories/book";
import { fetchIncomeExpenses, type ReportMode } from "@moneymap/client/data/reports";
import type { ColumnFilter, FilterItem } from "@moneymap/client/lib/filters";
import { includesMonth, monthsOf } from "@moneymap/client/lib/months";
import { choicesOf, hiddenAfter } from "@moneymap/client/reports/categoryChoices";
import {
  filtersBehind,
  makePivot,
  type Period,
  type PivotRow,
  sectionsOf,
} from "@moneymap/client/reports/pivot";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useKeptState } from "../app/useKeptState";
import { useReport } from "../app/useReport";
import { ColumnFilterPopup } from "../sheet/ColumnFilterPopup";
import { Timeline } from "../sheet/Timeline";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Segmented } from "../ui/Segmented";
import { Tip } from "../ui/Tip";
import { BreakdownCard } from "./BreakdownCard";
import { type Folds, NO_FOLDS, PivotTable } from "./PivotTable";
import { useTimeline } from "./useTimeline";

const MODES = [
  { value: "net", label: "Net" },
  { value: "cashflow", label: "Cashflow" },
] as const;
const MODE_TEXT: Record<ReportMode, { subtitle: string; total: string }> = {
  net: { subtitle: "Income and costs each month, after reimbursements.", total: "Net" },
  cashflow: { subtitle: "Money in and out each month, as it moved.", total: "Net cashflow" },
};

export function IncomeExpensesPage() {
  const { client, me } = useHousehold();
  const navigate = useNavigate();
  const records = useHouseholdState((s) => s.records);
  const home = useHomeCurrency();
  const [mode, setMode] = useKeptState<ReportMode>("report.mode", "net");
  const [folds, setFolds] = useKeptState<Folds>("report.folds", NO_FOLDS);
  const report = useReport(["incomeExpenses", mode], (c) => fetchIncomeExpenses(c, mode));

  const dates = (report?.cells ?? []).map(({ month }) => month);
  const timeline = useTimeline("incomeExpenses", dates);
  const { chosen } = timeline;
  const months = monthsOf(dates).filter((month) => !chosen || includesMonth(chosen, month));
  // The last answer still shows while the server works out the other mode.
  const shownMode = report?.mode ?? mode;
  const book = makeBook(records.category, sortInUse(records, me.userId));
  const sections = sectionsOf(shownMode, report?.cells ?? [], { book, accounts: records.account });
  const hidden = records.memberSettings.get(me.userId)?.reportHiddenIds ?? [];
  const hiddenIds = new Set(hidden);
  const choices = choicesOf(sections, records.category, hidden);
  const pivot = makePivot(sections, { months, hiddenIds }, MODE_TEXT[shownMode].total);

  const saveHidden = (reportHiddenIds: string[]) =>
    void saveEdits(client, [
      { op: "update", kind: "memberSettings", id: me.userId, patch: { reportHiddenIds } },
    ]);
  function chooseCategories(filter: ColumnFilter | null, choices: FilterItem[]) {
    const ticked = filter?.keys ?? choices.map(({ key }) => key);
    saveHidden(hiddenAfter(ticked, choices, records.category, hidden));
  }

  const isMonth = months.length === 1 && pivot.sections.length > 0;
  function open(row: PivotRow, period: Period) {
    if (!row.drill) return;
    void navigate({ to: row.drill.page, state: { filters: filtersBehind(row, period) } });
  }

  // One mode can be empty when the other isn't, such as after trades without fees.
  const hasModes = [records.transaction, records.transfer, records.trade].some((all) => all.size);
  const header = (
    // Everyone can choose what they see here.
    <PageHeader title="Income & expenses" subtitle={MODE_TEXT[mode].subtitle} canEdit stackActions>
      {dates.length > 0 && (
        <CategoryChoice choices={choices} hiddenIds={hiddenIds} onChange={chooseCategories} />
      )}
      {hasModes && (
        <>
          <Segmented
            label="Show"
            name="report-mode"
            options={MODES}
            value={mode}
            onChange={setMode}
          />
          <Tip label="Net or cashflow?" className="help-btn report-help" iconSize={16}>
            <span className="tip-row">
              <strong>Net</strong> After reimbursements. An expense counts in its own month, less
              what’s been paid back so far, and the payback isn’t counted as income. Of loans and
              investments, only interest and fees count.
            </span>
            <span className="tip-row">
              <strong>Cashflow</strong> In the month the money moved. Expenses count in full,
              paybacks count as income when they arrive, and loan payments and stock buys and sales
              count in full.
            </span>
          </Tip>
        </>
      )}
    </PageHeader>
  );

  if (report && !dates.length) {
    // The same element as below, so the header isn't replaced, and keeps focus, when the mode changes.
    return (
      <div>
        {header}
        <LeftOut currencies={report.leftOut} what="Amounts" />
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="bars" size={22} />
          </div>
          <h2>Nothing to show yet</h2>
          <p>Once there are transactions, they’re added up here by category and month.</p>
          <Link to="/transactions" className="btn btn-primary">
            Go to Transactions
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="sheet-page is-page-width">
      {header}
      {report && <LeftOut currencies={report.leftOut} what="Some amounts" />}
      {monthsOf(dates).length > 1 && (
        <section className="card time-card" aria-label="Months shown">
          <Timeline {...timeline} />
        </section>
      )}
      <div className={`report-body ${isMonth ? "is-month" : ""}`}>
        {pivot.sections.length > 0 && (
          <BreakdownCard
            sections={sections}
            pivot={pivot}
            months={months}
            home={home}
            onOpen={open}
          />
        )}
        <div className="pivot-area">
          <section
            className="card sheet-card pivot-card"
            aria-label="Amounts by category and month"
          >
            {!report && (
              <p className="empty-inline" role="status">
                Adding it up…
              </p>
            )}
            {report &&
              (pivot.sections.length ? (
                <PivotTable
                  pivot={pivot}
                  months={months}
                  home={home}
                  caption={`${shownMode === "net" ? "Net" : "Cashflow"} by category and month`}
                  folds={folds}
                  onFold={setFolds}
                  onOpen={open}
                />
              ) : (
                <div className="empty-inline">
                  Nothing in these months and categories.{" "}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      timeline.onChoose(null);
                      if (hidden.length) saveHidden([]);
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              ))}
          </section>
        </div>
      </div>
    </div>
  );
}

interface CategoryChoiceProps {
  choices: FilterItem[];
  hiddenIds: ReadonlySet<string>;
  onChange: (filter: ColumnFilter | null, choices: FilterItem[]) => void;
}

function CategoryChoice({ choices, hiddenIds, onChange }: CategoryChoiceProps) {
  // The popup keeps the choices from when it opened, also a subcategory that's just been put back.
  const [open, setOpen] = useState<{ anchor: Element; choices: FilterItem[] } | null>(null);
  const shown = choices.filter(({ key }) => !hiddenIds.has(key));
  const isAll = shown.length === choices.length;
  const [only] = shown;
  const place = new Map(choices.map(({ key }, i) => [key, i]));
  return (
    <>
      <button
        type="button"
        className={`select select-auto report-categories ${isAll ? "" : "is-on"}`}
        aria-haspopup="dialog"
        aria-expanded={open !== null}
        onClick={(e) => setOpen({ anchor: e.currentTarget, choices })}
      >
        {isAll && "All categories"}
        {!isAll && only && shown.length === 1 && only.label}
        {!isAll && shown.length !== 1 && (
          <>
            {shown.length} of {choices.length}
            <span className="hide-sm">&nbsp;categories</span>
          </>
        )}
      </button>
      {open && (
        <ColumnFilterPopup
          label="Categories"
          spec={{
            item: (choice: FilterItem) => choice,
            compare: (a, b) => (place.get(a.key) ?? 0) - (place.get(b.key) ?? 0),
          }}
          filter={isAll ? undefined : { keys: shown.map(({ key }) => key) }}
          preset={null}
          rows={open.choices}
          anchor={open.anchor}
          onChange={(filter) => onChange(filter, open.choices)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
