import type { Totals } from "@moneymap/client/data/reports";
import { type Currency, compactMoney, money } from "@moneymap/client/lib/money";
import { monthYearText } from "@moneymap/client/lib/months";
import { dayOf, isToday, monthEndsIn, type Point, whenOf } from "@moneymap/client/reports/netWorth";
import { rangeOf, scaleOf, ticksFor } from "@moneymap/client/reports/scale";
import { useRef } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { Txt } from "../ui/Txt";
import { colors, GAP, seriesColor } from "../ui/theme";

const LINES: { label: string; of: (totals: Totals) => number; color: string; width: number }[] = [
  { label: "Net worth", of: (t) => t.netWorth, color: colors.accent, width: 3.2 },
  { label: "Investments", of: (t) => t.investments, color: seriesColor(2), width: 2.4 },
  { label: "Cash", of: (t) => t.cash, color: seriesColor(1), width: 2.4 },
];
const [NET_WORTH] = LINES;

const TOP = 14;
const BOTTOM = 194;
// For the labels on the left.
const LEAST_LEFT = 52;
const LABEL_GAP = 6;
// At most, with larger text.
const LETTER = 7.8;
const RIGHT = 14;
const LABEL_WIDTH = 80;
// The labels have fixed places, so they can't grow as much as other text.
const LARGEST_LABEL = 1.15;

interface Props {
  points: readonly Point[];
  home: Currency;
  // The place of the point that's looked at. Null is the last one.
  picked: number | null;
  onPick: (at: number | null) => void;
}

// Touching it anywhere picks the point closest to there.
export function LineChart({ points, home, picked, onPick }: Props) {
  const width = useWindowDimensions().width - 2 * GAP;
  const pickedBefore = useRef(picked);
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last) return null;

  const [least, most] = rangeOf(points.flatMap(({ totals }) => LINES.map(({ of }) => of(totals))));
  const ticks = ticksFor(Math.min(0, least), Math.max(0, most) * 1.04, 4);
  const tickTexts = ticks.map((tick) => compactMoney(tick, home));
  const left = Math.max(LEAST_LEFT, ...tickTexts.map((text) => text.length * LETTER + LABEL_GAP));
  const xOf = scaleOf(dayOf(first), dayOf(last), left, width - RIGHT);
  const xs = points.map((point) => xOf(dayOf(point)));
  const yOf = scaleOf(ticks[0] ?? 0, ticks.at(-1) ?? 0, BOTTOM, TOP);

  const lastAt = points.length - 1;
  const at = picked ?? lastAt;
  const shown = points[at] ?? last;
  const gapTo = (x: number) => (i: number) => Math.abs((xs[i] ?? 0) - x);
  function pick(x: number) {
    const gap = gapTo(x);
    const closest = xs.reduce((best, _, i) => (gap(i) < gap(best) ? i : best), 0);
    onPick(closest === lastAt ? null : closest);
  }
  const monthEnds = monthEndsIn(points);
  // By month, because day by day would take too long.
  const step = (by: number) => {
    const next = by > 0 ? monthEnds.find((i) => i > at) : (monthEnds.findLast((i) => i < at) ?? 0);
    onPick(next === undefined || next === lastAt ? null : next);
  };

  const middleOf = gapTo((left + width - RIGHT) / 2);
  const middle = monthEnds.reduce((best, i) => (middleOf(i) < middleOf(best) ? i : best), lastAt);
  const middleX = xs[middle] ?? 0;
  const hasMiddle =
    middleX - left > LABEL_WIDTH * 1.5 && width - RIGHT - middleX > LABEL_WIDTH * 1.5;
  const dateOf = (point: Point) =>
    isToday(point) ? "Today" : monthYearText(point.date.slice(0, 7));

  return (
    <View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Net worth, investments and cash over time"
        accessibilityValue={{
          text: [
            whenOf(shown),
            ...LINES.map(
              ({ label, of }) => `${label} ${money(of(shown.totals), home, { whole: true })}`,
            ),
          ].join(", "),
        }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) =>
          step(nativeEvent.actionName === "increment" ? 1 : -1)
        }
        onStartShouldSetResponder={() => true}
        onResponderGrant={({ nativeEvent }) => {
          pickedBefore.current = picked;
          pick(nativeEvent.locationX);
        }}
        onResponderMove={({ nativeEvent }) => pick(nativeEvent.locationX)}
        // It turned out to be for scrolling the page.
        onResponderTerminate={() => onPick(pickedBefore.current)}
      >
        {/* So that the places of touches are always inside the view that asks for them. */}
        <View style={styles.plot} pointerEvents="none">
          <Svg width={width} height={BOTTOM + 8}>
            {ticks.map((tick) => (
              <Line
                key={tick}
                x1={left}
                x2={width - RIGHT}
                y1={yOf(tick)}
                y2={yOf(tick)}
                stroke={tick === 0 ? colors.borderStrong : colors.border}
                strokeWidth={1}
              />
            ))}
            {picked !== null && (
              <Line
                x1={xs[at] ?? 0}
                x2={xs[at] ?? 0}
                y1={TOP}
                y2={BOTTOM}
                stroke={colors.text3}
                strokeWidth={1}
              />
            )}
            {LINES.toReversed().map(({ label, of, color, width: strokeWidth }) => (
              <Path
                key={label}
                d={points
                  .map(({ totals }, i) => `${i ? "L" : "M"}${xs[i]},${yOf(of(totals))}`)
                  .join("")}
                fill="none"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {(picked === null ? LINES.filter((line) => line === NET_WORTH) : LINES).map(
              ({ label, of, color }) => (
                <Circle
                  key={label}
                  cx={xs[at] ?? 0}
                  cy={yOf(of(shown.totals))}
                  r={6}
                  fill={color}
                  stroke={colors.surface}
                  strokeWidth={2}
                />
              ),
            )}
          </Svg>
          {ticks.map((tick, i) => (
            <Txt
              key={tick}
              look="small"
              isNumber
              maxFontSizeMultiplier={LARGEST_LABEL}
              style={[styles.tick, { top: yOf(tick) - 9, width: left - LABEL_GAP }]}
            >
              {tickTexts[i]}
            </Txt>
          ))}
          <View style={[styles.dates, { marginLeft: left }]}>
            <Txt look="small" style={styles.date} maxFontSizeMultiplier={LARGEST_LABEL}>
              {dateOf(first)}
            </Txt>
            <Txt look="small" style={styles.date} maxFontSizeMultiplier={LARGEST_LABEL}>
              {dateOf(last)}
            </Txt>
            {hasMiddle && points[middle] && (
              <Txt
                look="small"
                maxFontSizeMultiplier={LARGEST_LABEL}
                style={[styles.date, styles.middle, { left: middleX - left - LABEL_WIDTH / 2 }]}
              >
                {dateOf(points[middle])}
              </Txt>
            )}
          </View>
        </View>
      </View>
      <View style={styles.legend}>
        {LINES.map(({ label, color }) => (
          <View key={label} style={styles.key}>
            <View style={[styles.dash, { backgroundColor: color }]} />
            <Txt look="label" style={styles.keyText}>
              {label}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { paddingTop: 6 },
  tick: {
    position: "absolute",
    left: 0,
    marginTop: 6,
    textAlign: "right",
    fontSize: 12.5,
  },
  dates: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginRight: RIGHT,
  },
  date: { fontSize: 12.5 },
  middle: { position: "absolute", width: LABEL_WIDTH, textAlign: "center" },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 18,
    rowGap: 4,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
  },
  key: { flexDirection: "row", alignItems: "center", gap: 7 },
  dash: { width: 14, height: 4, borderRadius: 2 },
  keyText: { fontSize: 14, lineHeight: 19, fontWeight: "500" },
});
