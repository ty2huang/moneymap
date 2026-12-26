import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money, wholeChange } from "@moneymap/client/lib/money";
import { brief, isToday, type Point, stepsBetween } from "@moneymap/client/reports/netWorth";
import { scaleOf } from "@moneymap/client/reports/scale";
import { StyleSheet, View } from "react-native";
import { Card, Divider } from "../ui/Card";
import { changeColor } from "../ui/change";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

interface Props {
  from: Point;
  to: Point;
  home: Currency;
}

const dateOf = (point: Point) =>
  isToday(point)
    ? "Today"
    : fmtDate(point.date, { month: "long", day: "numeric", year: "numeric" });

// How net worth went from one to the other. Each bar starts where the one above ends.
export function Changes({ from, to, home }: Props) {
  let end = from.totals.netWorth;
  const bars = stepsBetween(from.totals, to.totals).map((step) => {
    const start = end;
    end += step.change;
    return { ...step, start, end };
  });
  const ends = [from.totals.netWorth, ...bars.map((bar) => bar.end)];
  const shareOf = scaleOf(Math.min(...ends), Math.max(...ends), 0, 100);
  return (
    <Card style={styles.changes}>
      <Total point={from} home={home} />
      {bars.map(({ part, change, start, end }) => {
        const [left, right] = [shareOf(Math.min(start, end)), shareOf(Math.max(start, end))];
        return (
          <View
            key={part.label}
            style={styles.row}
            accessible
            accessibilityLabel={`${part.label}, ${wholeChange(change, home)}`}
          >
            <Txt look="label" numberOfLines={1} style={styles.label}>
              {part.short}
            </Txt>
            <View style={styles.track}>
              <View
                style={[
                  styles.bar,
                  {
                    left: `${left}%`,
                    width: `${right - left}%`,
                    backgroundColor: change < 0 ? colors.down : colors.accent,
                  },
                ]}
              />
            </View>
            <Txt isNumber numberOfLines={1} color={changeColor(change)} style={styles.amount}>
              {brief(change, home, true)}
            </Txt>
          </View>
        );
      })}
      {!bars.length && <Txt look="label">Nothing changed.</Txt>}
      <Divider />
      <Total point={to} home={home} />
    </Card>
  );
}

const Total = ({ point, home }: { point: Point; home: Currency }) => (
  <View style={styles.total} accessible>
    <Txt look="strong">{dateOf(point)}</Txt>
    <Txt look="strong" isNumber>
      {money(point.totals.netWorth, home, { whole: true })}
    </Txt>
  </View>
);

const styles = StyleSheet.create({
  changes: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  total: {
    minHeight: 30,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  row: { minHeight: 26, flexDirection: "row", alignItems: "center", gap: 8 },
  label: { width: 96 },
  track: { flex: 1, height: 18 },
  bar: { position: "absolute", top: 0, bottom: 0, minWidth: 3, borderRadius: 5 },
  amount: { width: 72, textAlign: "right", fontWeight: "600" },
});
