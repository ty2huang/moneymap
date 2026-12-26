import { makeBook, sortInUse } from "@moneymap/client/categories/book";
import { fetchIncomeExpenses, type ReportMode } from "@moneymap/client/data/reports";
import { startFor } from "@moneymap/client/data/startDate";
import { money } from "@moneymap/client/lib/money";
import { type Months, monthsOf } from "@moneymap/client/lib/months";
import type { IconName } from "@moneymap/client/look/icons";
import { wholeText } from "@moneymap/client/overview/summary";
import { choicesOf, hiddenAfter } from "@moneymap/client/reports/categoryChoices";
import { makePivot, type Pivot, type PivotRow, sectionsOf } from "@moneymap/client/reports/pivot";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import {
  saveEdits,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useReport,
  useSettings,
  useToday,
} from "../household/household";
import { LeftOut } from "../household/LeftOut";
import { wholeTradeView } from "../investments/view";
import { DatesChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { ALL, periodFor, periodOf, periodStill } from "../lists/period";
import { Button } from "../ui/Button";
import { Card, Divider, Empty, Part } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { ListPage } from "../ui/Page";
import { Segments } from "../ui/Segments";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { CategoryChip } from "./CategoryChip";
import { CategoryLines } from "./CategoryLines";
import { FlowBars } from "./FlowBars";
import { behind, flowBars, flowsIn, linesFor, monthsShown, titleFor } from "./view";

const MODES = [
  { key: "net", label: "Net" },
  { key: "cashflow", label: "Cashflow" },
] as const;
const MODE_TEXT: Record<ReportMode, { total: string; note: string; otherIcon: IconName }> = {
  net: { total: "Net", note: "After reimbursements.", otherIcon: "percent" },
  cashflow: { total: "Net cashflow", note: "In the month the money moved.", otherIcon: "transfer" },
};

export function IncomeExpenses() {
  const { client, me, views } = useHousehold();
  const router = useRouter();
  const today = useToday();
  const records = useHouseholdState((s) => s.records);
  const startFrom = startFor(useSettings(), "incomeExpenses");
  const { mode, dates: chosen } = useStore(views.incomeExpenses);
  const report = useReport(["incomeExpenses", mode], (c) => fetchIncomeExpenses(c, mode));

  const cells = report?.cells;
  const { category, account, memberSettings } = records;
  const book = useMemo(
    () => makeBook(category, sortInUse(records, me.userId)),
    [category, records, me.userId],
  );
  // The last answer still shows while the server works out the other mode.
  const shownMode = report?.mode ?? mode;
  const sections = useMemo(
    () => sectionsOf(shownMode, cells ?? [], { book, accounts: account }),
    [shownMode, cells, book, account],
  );
  const hidden = memberSettings.get(me.userId)?.reportHiddenIds ?? [];
  const period = periodOf(periodStill(chosen, startFrom), startFrom);
  const dates = (cells ?? []).map(({ month }) => month);
  const months = monthsShown(dates, period, startFrom, today);
  const pivot = makePivot(sections, { months, hiddenIds: new Set(hidden) }, "");
  const choices = choicesOf(sections, category, hidden);

  const chooseDates = (dates: string) => views.incomeExpenses.setState({ dates });
  const saveHidden = (reportHiddenIds: string[]) =>
    void saveEdits(client, [
      { op: "update", kind: "memberSettings", id: me.userId, patch: { reportHiddenIds } },
    ]);

  // One mode can be empty when the other isn't, such as after trades without fees.
  const hasModes = [records.transaction, records.transfer, records.trade].some((x) => x.size);
  return (
    <ListPage>
      <View style={styles.filters}>
        {hasModes && (
          <Segments
            options={MODES}
            value={mode}
            onChange={(key) => views.incomeExpenses.setState({ mode: key })}
          />
        )}
        {dates.length > 0 && (
          <Chips>
            <DatesChip
              rows={monthsOf(dates).map((date) => ({ date }))}
              period={period}
              startFrom={startFrom}
              today={today}
              onChoose={chooseDates}
            />
            {choices.length > 0 && (
              <CategoryChip
                choices={choices}
                hidden={hidden}
                onChange={(ticked, among) =>
                  saveHidden(hiddenAfter(ticked, among, category, hidden))
                }
              />
            )}
          </Chips>
        )}
      </View>
      {report && <LeftOut currencies={report.leftOut} what="Some amounts" />}
      {!report && (
        <Card isPadded>
          <Txt look="label">Adding it up…</Txt>
        </Card>
      )}
      {report && !dates.length && (
        <Empty
          icon="bars"
          title="Nothing to show yet"
          text="Once there are transactions, they’re added up here by category and month."
        >
          <Button label="Go to Activity" onPress={() => router.navigate("/activity")} />
        </Empty>
      )}
      {dates.length > 0 && !pivot.sections.length && (
        <NothingFound
          what="amounts"
          onClear={() => {
            chooseDates(ALL);
            if (hidden.length) saveHidden([]);
          }}
        />
      )}
      {pivot.sections.length > 0 && (
        <Amounts
          // What's picked in the chart isn't there anymore when the dates change.
          key={period}
          pivot={pivot}
          months={months}
          mode={shownMode}
          period={period}
          startFrom={startFrom}
        />
      )}
    </ListPage>
  );
}

interface AmountsProps {
  pivot: Pivot;
  months: Months;
  mode: ReportMode;
  period: string;
  startFrom: string | null;
}

function Amounts({ pivot, months, mode, period, startFrom }: AmountsProps) {
  const router = useRouter();
  const home = useHomeCurrency();
  const today = useToday();
  const settings = useSettings();
  const { views } = useHousehold();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const bars = flowBars(months);
  const picked = bars.find(({ id }) => id === pickedId);
  const shown = picked ?? { id: period, label: "", months };
  const { cameIn, wentOut } = flowsIn(pivot, shown);
  const { total, note, otherIcon } = MODE_TEXT[mode];

  function open(row: PivotRow) {
    const list = behind(row);
    if (!list) return;
    const dates = periodFor(shown.id, startFrom, startFor(settings, list.page), today);
    if (list.page === "transactions") {
      views.transactions.setState({ ...list.view, period: dates });
    } else if (list.page === "transfers") {
      views.transfers.setState({ ...list.view, period: dates });
    } else views.trades.setState({ ...wholeTradeView, ...list.view, period: dates });
    router.navigate({ pathname: "/activity", params: { page: list.page } });
  }

  return (
    <>
      <Card>
        <View style={styles.net} accessible>
          <Txt look="label">
            {picked ? `${total} for ${picked.label}` : titleFor(total, period, startFrom, today)}
          </Txt>
          <Txt look="amount" isNumber numberOfLines={1} adjustsFontSizeToFit>
            {money(cameIn - wentOut, home, { whole: true, signed: true })}
          </Txt>
          <Txt look="small">{note}</Txt>
        </View>
        {bars.length > 1 && (
          <FlowBars
            bars={bars}
            pivot={pivot}
            home={home}
            pickedId={picked?.id ?? null}
            onPick={(id) => setPickedId(id === pickedId ? null : id)}
          />
        )}
        <Divider />
        <View style={styles.flows}>
          <Flow label="Came in" text={wholeText(cameIn, home)} color={colors.accent} />
          <Flow label="Went out" text={wholeText(wentOut, home)} color={colors.out} />
        </View>
      </Card>
      {(["expense", "income"] as const).map((flow) => {
        const lines = linesFor(pivot, flow, shown);
        if (!lines.length) return null;
        return (
          <Part
            key={flow}
            title={flow === "expense" ? "Where it went" : "Where it came from"}
            aside={
              <Txt look="heading" isNumber style={styles.sum}>
                {wholeText(flow === "expense" ? wentOut : cameIn, home)}
              </Txt>
            }
          >
            <CategoryLines
              lines={lines}
              home={home}
              hasBars={flow === "expense"}
              otherIcon={otherIcon}
              canOpen={(row) => behind(row) !== null}
              onOpen={open}
            />
          </Part>
        );
      })}
    </>
  );
}

const Flow = ({ label, text, color }: { label: string; text: string; color: string }) => (
  <View style={styles.flow} accessible>
    <View style={styles.flowLabel}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Txt look="small">{label}</Txt>
    </View>
    <Txt look="heading" isNumber numberOfLines={1} adjustsFontSizeToFit>
      {text}
    </Txt>
  </View>
);

const styles = StyleSheet.create({
  filters: { gap: 12 },
  net: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 1 },
  flows: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  flow: { flex: 1 },
  flowLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  sum: { fontSize: 16 },
});
