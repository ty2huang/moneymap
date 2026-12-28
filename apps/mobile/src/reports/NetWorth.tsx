import { fetchNetWorth } from "@moneymap/client/data/reports";
import { startFor } from "@moneymap/client/data/startDate";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { amountText } from "@moneymap/client/overview/summary";
import {
  areDaily,
  FIGURES,
  isToday,
  leftOutOf,
  type Point,
} from "@moneymap/client/reports/netWorth";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import {
  useHomeCurrency,
  useHousehold,
  useReport,
  useSettings,
  useToday,
} from "../household/household";
import { LeftOut } from "../household/LeftOut";
import { ChooserChip, DatesChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { ALL, periodOf, periodStill } from "../lists/period";
import { Card, Empty, Part } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { changeColor, changeText } from "../ui/change";
import { ListPage } from "../ui/Page";
import { Pill } from "../ui/Pill";
import { Txt } from "../ui/Txt";
import { card } from "../ui/theme";
import { Changes } from "./Changes";
import { LineChart } from "./LineChart";
import { pointsShown, yearEnds } from "./view";

const unitsFor = (isDaily: boolean) =>
  [
    { key: "days", label: isDaily ? "By day" : "By month" },
    { key: "years", label: "By year" },
  ] as const;

const [NET_WORTH, ...PARTS] = FIGURES;
const TILE_LABELS: Record<string, string> = {
  "Cash available": "Cash",
  "Loans & credit cards": "Loans & cards",
};

export function NetWorth() {
  const { views } = useHousehold();
  const today = useToday();
  const startFrom = startFor(useSettings(), "netWorth");
  const { unit, dates: chosen } = useStore(views.netWorth);
  const report = useReport(["netWorth"], fetchNetWorth);

  if (!report) {
    return (
      <ListPage>
        <Card isPadded>
          <Txt look="label">Adding it up…</Txt>
        </Card>
      </ListPage>
    );
  }
  const all = report.points;
  const period = periodOf(periodStill(chosen, startFrom), startFrom);
  // With only today there are no dates to choose, so those chosen before don't count.
  const daily = all.length > 1 ? pointsShown(all, period, startFrom, today) : all;
  const yearly = yearEnds(daily);
  const canBeYearly = yearly.length > 2;
  const points = canBeYearly && unit === "years" ? yearly : daily;
  return (
    <ListPage>
      {all.length > 1 && (
        <Chips>
          <DatesChip
            rows={all}
            period={period}
            startFrom={startFrom}
            today={today}
            onChoose={(dates) => views.netWorth.setState({ dates })}
          />
          {canBeYearly && (
            <ChooserChip
              what="Points in the chart"
              options={unitsFor(areDaily(all))}
              chosen={unit}
              isOn={unit === "years"}
              onChoose={(unit) => views.netWorth.setState({ unit })}
            />
          )}
        </Chips>
      )}
      <LeftOut currencies={leftOutOf(points)} what="Accounts" />
      {points.length > 0 && <Worth key={`${period} ${unit}`} points={points} />}
      {all.length > 1 && !points.length && (
        <NothingFound what="amounts" onClear={() => views.netWorth.setState({ dates: ALL })} />
      )}
      {all.length < 2 && (
        <Empty
          icon="lineChart"
          title="Nothing to chart yet"
          text="Net worth is charted here once there’s more than today to show."
        />
      )}
    </ListPage>
  );
}

const whenOf = (point: Point) =>
  isToday(point)
    ? "today"
    : fmtDate(point.date, { month: "short", day: "numeric", year: "numeric" });

function Worth({ points }: { points: readonly Point[] }) {
  const home = useHomeCurrency();
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const picked = points.findIndex(({ date }) => date === pickedDate);
  const [first, last] = [points[0], points[picked] ?? points.at(-1)];
  if (!first || !last || !NET_WORTH) return null;
  const from = first === last ? null : first;
  const [was, is] = [NET_WORTH.of(first.totals), NET_WORTH.of(last.totals)];
  return (
    <>
      <Card>
        <View style={[styles.worth, points.length < 2 && styles.worthAlone]} accessible>
          <Txt look="label">Net worth {isToday(last) ? "today" : `on ${whenOf(last)}`}</Txt>
          <Txt look="amount" isNumber numberOfLines={1} adjustsFontSizeToFit>
            {amountText(is, home)}
          </Txt>
          {from && (
            <Pill
              isLarge
              tone={is < was ? "down" : "good"}
              parts={[changeText(is - was, home, was > 0 ? was : null), `since ${whenOf(from)}`]}
            />
          )}
        </View>
        {points.length > 1 && (
          <LineChart
            points={points}
            home={home}
            picked={picked < 0 ? null : picked}
            onPick={(i) => setPickedDate(i === null ? null : (points[i]?.date ?? null))}
          />
        )}
      </Card>
      <View style={styles.tiles}>
        {PARTS.map(({ label, of }) => (
          <Figure
            key={label}
            label={TILE_LABELS[label] ?? label}
            cents={of(last.totals)}
            change={from && of(last.totals) - of(from.totals)}
            isOwed={label === "Loans & credit cards"}
            home={home}
          />
        ))}
      </View>
      {from && (
        <Part title="What changed it">
          <Changes from={from} to={last} home={home} />
        </Part>
      )}
    </>
  );
}

interface FigureProps {
  label: string;
  cents: number;
  change: number | null;
  isOwed: boolean;
  home: Currency;
}

const Figure = ({ label, cents, change, isOwed, home }: FigureProps) => (
  <View style={[card, styles.tile]} accessible>
    <Txt look="small">{label}</Txt>
    <Txt look="heading" isNumber numberOfLines={1} adjustsFontSizeToFit style={styles.tileAmount}>
      {money(cents, home)}
    </Txt>
    {change !== null && (
      <Txt look="small" isNumber color={changeColor(isOwed ? -change : change)}>
        {money(change, home, { signed: true })}
      </Txt>
    )}
  </View>
);

const styles = StyleSheet.create({
  worth: { paddingHorizontal: 16, paddingTop: 14, gap: 3 },
  worthAlone: { paddingBottom: 14 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  // Two beside each other.
  tile: { flexGrow: 1, flexBasis: "40%", paddingHorizontal: 14, paddingVertical: 12, gap: 1 },
  tileAmount: { fontSize: 19, lineHeight: 25 },
});
