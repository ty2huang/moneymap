import type { Totals } from "@moneymap/client/data/reports";
import { OWED, OWNED, owedOf, ownedOf, type Part } from "@moneymap/client/data/totals";
import type { Currency } from "@moneymap/client/lib/money";
import { shareText, wholeText } from "@moneymap/client/overview/summary";
import { StyleSheet, View } from "react-native";
import { Card, Divider } from "../ui/Card";
import { Txt } from "../ui/Txt";
import { seriesColor } from "../ui/theme";

interface Props {
  totals: Totals;
  home: Currency;
}

export function Breakdown({ totals, home }: Props) {
  // Both bars are on one scale, so their lengths can be compared.
  const most = Math.max(ownedOf(totals), owedOf(totals));
  const side = { totals, home, most };
  return (
    <Card style={styles.breakdown}>
      <Side title="Own" parts={OWNED} total={ownedOf(totals)} {...side} />
      <Divider />
      <Side title="Owe" parts={OWED} total={owedOf(totals)} {...side} />
    </Card>
  );
}

interface SideProps extends Props {
  title: string;
  parts: readonly Part[];
  total: number;
  most: number;
}

function Side({ title, parts, totals, total, most, home }: SideProps) {
  const amounts = parts
    .map(({ label, of, series }) => ({ label, value: of(totals), color: seriesColor(series) }))
    .filter(({ value }) => value);
  return (
    <View style={styles.side}>
      <View style={styles.line} accessible>
        <Txt look="strong">{title}</Txt>
        <Txt look="heading" isNumber style={styles.total}>
          {wholeText(total, home)}
        </Txt>
      </View>
      {total > 0 && (
        // The list below says the same.
        <View
          style={[styles.bar, { width: `${(total / most) * 100}%` }]}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {amounts
            .filter(({ value }) => value > 0)
            .map(({ label, value, color }) => (
              <View
                key={label}
                style={[styles.part, { flexGrow: value, backgroundColor: color }]}
              />
            ))}
        </View>
      )}
      {amounts.map(({ label, value, color }) => (
        <View key={label} style={styles.row} accessible>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <Txt look="label" style={styles.label}>
            {label}
          </Txt>
          <Txt isNumber style={styles.value}>
            {wholeText(value, home)}
          </Txt>
          <Txt look="small" isNumber style={styles.share}>
            {shareText(value, total)}
          </Txt>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  breakdown: { padding: 16, gap: 16 },
  side: { gap: 10 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  total: { fontSize: 18 },
  bar: {
    height: 12,
    minWidth: 6,
    flexDirection: "row",
    gap: 2,
    borderRadius: 6,
    overflow: "hidden",
  },
  part: { flexBasis: 0, minWidth: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  label: { flex: 1 },
  value: { fontWeight: "600" },
  share: { minWidth: 36, textAlign: "right" },
});
