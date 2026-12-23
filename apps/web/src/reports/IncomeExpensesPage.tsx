import { useState } from "react";
import {
  saveEdits,
  startFor,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useSettings,
} from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useReport } from "../app/useReport";
import { makeBook, sortInUse } from "../categories/book";
import { fetchIncomeExpenses, type ReportMode } from "../data/reports";
import { money } from "../lib/money";
import { monthYearText } from "../sheet/months";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Segmented } from "../ui/Segmented";
import { Stat } from "../ui/Stat";
import { ColumnChart } from "./ColumnChart";
import { RangeSelect } from "./RangeSelect";
import { ReportCategories } from "./ReportCategories";
import { ALL, isInRange, monthsSince, type Range } from "./range";
import { StatementTable } from "./StatementTable";
import { makeStatement } from "./statement";

const INCOME_COLOR = "var(--chart-income)";
const SPENT_COLOR = "var(--chart-spent)";

const MODES = [
  { value: "net", label: "What it cost" },
  { value: "cashflow", label: "Money in and out" },
] as const;
const PERIODS = [
  { value: "months", label: "Months" },
  { value: "years", label: "Years" },
] as const;
const MOST_MONTHS = 24;

export function IncomeExpensesPage() {
  const { client, me } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const settings = useSettings();
  const home = useHomeCurrency();
  const [mode, setMode] = useState<ReportMode>("net");
  const [chosenRange, setRange] = useState<Range | null>(null);
  const [chosenPeriod, setPeriod] = useState<"months" | "years" | null>(null);
  const [isChoosing, setIsChoosing] = useState(false);
  const report = useReport(["incomeExpenses", mode], (c) => fetchIncomeExpenses(c, mode));

  const range = chosenRange ?? startFor(settings, "incomeExpenses") ?? ALL;
  const first = report?.cells.reduce<string | undefined>(
    (least, { month }) => (least && least < month ? least : month),
    undefined,
  );
  const months = monthsSince(first).filter((month) => isInRange(month, range));
  const period = chosenPeriod ?? (months.length > MOST_MONTHS ? "years" : "months");
  const hidden = records.memberSettings.get(me.userId)?.reportHiddenIds ?? [];
  const book = makeBook(records.category, sortInUse(records, me.userId));
  // The last answer still shows while the server works out the other mode.
  const shownMode = report?.mode ?? mode;
  const statement = makeStatement(report?.cells ?? [], {
    mode: shownMode,
    months,
    isYearly: period === "years",
    book,
    accounts: records.account,
    hiddenIds: new Set(hidden),
  });
  const { periods, income, spent, net } = statement;
  const text = (cents: number) => (report ? money(cents, home) : "…");
  const nameOf = (name: string) => (period === "years" ? name : monthYearText(name));
  const kept = income.total > 0 ? Math.round((net.total / income.total) * 100) : null;

  function saveHidden(reportHiddenIds: string[]) {
    setIsChoosing(false);
    void saveEdits(client, [
      { op: "update", kind: "memberSettings", id: me.userId, patch: { reportHiddenIds } },
    ]);
  }

  return (
    <>
      <PageHeader
        title="Income & expenses"
        subtitle={
          mode === "net"
            ? "What you earned and what things cost you, after reimbursements."
            : "Money as it came in and went out, with loan payments and share trades."
        }
        // Everyone can choose what they see here.
        canEdit
      >
        <button type="button" className="btn btn-secondary" onClick={() => setIsChoosing(true)}>
          <Icon name="filter" size={16} />
          {hidden.length ? `Categories (${hidden.length} left out)` : "Categories"}
        </button>
      </PageHeader>
      <div className="toolbar report-toolbar">
        <RangeSelect first={first} range={range} onChange={setRange} />
        <Segmented
          label="What to count"
          name="report-mode"
          options={MODES}
          value={mode}
          onChange={setMode}
        />
        <Segmented
          label="Columns"
          name="report-period"
          options={PERIODS}
          value={period}
          onChange={setPeriod}
        />
      </div>
      {report && <LeftOut currencies={report.leftOut} what="Some amounts" />}
      <div className="stats">
        <Stat
          label={income.label}
          icon="arrowDown"
          value={text(income.total)}
          note={average(income.total)}
        />
        <Stat
          label={spent.label}
          icon="arrowUp"
          value={text(spent.total)}
          note={average(spent.total)}
        />
        <Stat
          label={net.label}
          icon="wallet"
          value={text(net.total)}
          note={kept === null ? "Income minus spending" : `${kept}% of your income`}
        />
      </div>
      {report &&
        (statement.sections.length ? (
          <>
            <section className="card chart-card">
              <ColumnChart
                label={`Income and spending by ${period === "years" ? "year" : "month"}`}
                home={home}
                periods={periods}
                series={[
                  { label: income.label, color: INCOME_COLOR, values: income.amounts },
                  { label: spent.label, color: SPENT_COLOR, values: spent.amounts },
                ]}
                readoutOf={(i) => ({
                  title: nameOf(periods[i] ?? ""),
                  rows: [
                    {
                      label: income.label,
                      value: money(income.amounts[i] ?? 0, home),
                      color: INCOME_COLOR,
                    },
                    {
                      label: spent.label,
                      value: money(spent.amounts[i] ?? 0, home),
                      color: SPENT_COLOR,
                    },
                    { label: net.label, value: money(net.amounts[i] ?? 0, home) },
                  ],
                })}
              />
            </section>
            <StatementTable
              // Starts at the latest month again when the columns change.
              key={`${shownMode} ${periods[0]} ${periods.length}`}
              statement={statement}
              home={home}
              nameOf={nameOf}
            />
          </>
        ) : (
          <div className="card empty">
            <div className="empty-icon">
              <Icon name="bars" size={22} />
            </div>
            <h2>Nothing to show for these dates</h2>
            <p>Add transactions, or choose other dates or categories.</p>
          </div>
        ))}
      {isChoosing && (
        <ReportCategories
          book={book}
          hidden={hidden}
          onSave={saveHidden}
          onClose={() => setIsChoosing(false)}
        />
      )}
    </>
  );

  function average(total: number) {
    if (!report || !months.length) return "";
    return months.length > 1
      ? `${money(Math.round(total / months.length), home)} a month on average`
      : monthYearText(months[0] ?? "", "long");
  }
}
