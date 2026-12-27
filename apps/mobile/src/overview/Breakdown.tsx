import type { Totals } from "@moneymap/client/data/reports";
import { owedOf, ownedOf } from "@moneymap/client/data/totals";
import type { Currency } from "@moneymap/client/lib/money";
import { type OverviewPart, OWE_PARTS, OWN_PARTS } from "@moneymap/client/overview/parts";
import { amountText } from "@moneymap/client/overview/summary";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Divider } from "../ui/Card";
import { Chevron } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors, seriesColor } from "../ui/theme";

interface Props {
  totals: Totals;
  home: Currency;
}

export function Breakdown({ totals, home }: Props) {
  // Both bars are on one scale, so their lengths can be compared.
  const most = Math.max(ownedOf(totals), owedOf(totals));
  const side = { totals, home, most };
  return (
    <Card>
      <Side title="Own" parts={OWN_PARTS} total={ownedOf(totals)} {...side} />
      <Divider inset={16} />
      <Side title="Owe" parts={OWE_PARTS} total={owedOf(totals)} {...side} />
    </Card>
  );
}

interface SideProps extends Props {
  title: string;
  parts: readonly OverviewPart[];
  total: number;
  most: number;
}

function Side({ title, parts, totals, total, most, home }: SideProps) {
  const router = useRouter();
  const amounts = parts
    .map(({ of, series, ...part }) => ({ ...part, value: of(totals), color: seriesColor(series) }))
    .filter(({ value }) => value);
  return (
    <View style={[styles.side, !amounts.length && styles.empty]}>
      <View style={styles.line} accessible>
        <Txt look="strong">{title}</Txt>
        <Txt look="heading" isNumber style={styles.total}>
          {amountText(total, home)}
        </Txt>
      </View>
      {total > 0 && (
        // The list below says the same.
        <View
          style={styles.track}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <View style={[styles.bar, { width: `${(total / most) * 100}%` }]}>
            {amounts
              .filter(({ value }) => value > 0)
              .map(({ label, value, color }) => (
                <View
                  key={label}
                  style={[styles.part, { flexGrow: value, backgroundColor: color }]}
                />
              ))}
          </View>
        </View>
      )}
      {amounts.map(({ label, page, value, color }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={() => router.navigate({ pathname: "/balances", params: { page } })}
        >
          <View style={[styles.dot, { backgroundColor: color }]} />
          <Txt look="label" style={styles.label}>
            {label}
          </Txt>
          <Txt isNumber style={styles.value}>
            {amountText(value, home)}
          </Txt>
          <Chevron />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  side: { paddingTop: 16, paddingBottom: 6 },
  empty: { paddingBottom: 16 },
  line: {
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
  },
  total: { fontSize: 18 },
  track: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4 },
  bar: {
    height: 12,
    minWidth: 6,
    flexDirection: "row",
    gap: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  part: { flexBasis: 0, minWidth: 3 },
  row: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  pressed: { backgroundColor: colors.surface2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  label: { flex: 1 },
  value: { fontWeight: "600" },
});
