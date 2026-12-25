import type { Totals } from "@moneymap/client/data/reports";
import { OWED, OWNED, owedOf, ownedOf, type Part } from "@moneymap/client/data/totals";
import type { Currency } from "@moneymap/client/lib/money";
import { shareText, wholeText } from "@moneymap/client/overview/summary";
import { StyleSheet, View } from "react-native";
import { Divider } from "../ui/Card";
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
    <View style={styles.breakdown}>
      <Side title="What you own" parts={OWNED} total={ownedOf(totals)} {...side} />
      <Side title="What you owe" parts={OWED} total={owedOf(totals)} {...side} />
      <Divider />
      <View style={styles.line}>
        <Txt look="strong">Net worth</Txt>
        <Txt look="heading" isNumber>
          {wholeText(totals.netWorth, home)}
        </Txt>
      </View>
    </View>
  );
}

interface SideProps extends Props {
  title: string;
  parts: readonly Part[];
  total: number;
  most: number;
}

function Side({ title, parts, totals, total, most, home }: SideProps) {
  const amounts = parts.map(({ label, of, series }) => ({
    label,
    value: of(totals),
    color: seriesColor(series),
  }));
  return (
    <View style={styles.side}>
      <View style={styles.line}>
        <Txt look="strong">{title}</Txt>
        <Txt look="strong" isNumber>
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
        <View key={label} style={[styles.row, !value && styles.none]} accessible>
          <View style={[styles.swatch, { backgroundColor: color }]} />
          <Txt look="label" style={styles.label}>
            {label}
          </Txt>
          <Txt look="label" isNumber color={colors.text}>
            {wholeText(value, home)}
          </Txt>
          <Txt look="label" isNumber color={colors.text3} style={styles.share}>
            {shareText(value, total)}
          </Txt>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  breakdown: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 16, gap: 18 },
  side: { gap: 8 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  bar: {
    height: 14,
    minWidth: 6,
    flexDirection: "row",
    gap: 2,
    marginBottom: 2,
    borderRadius: 4,
    overflow: "hidden",
  },
  part: { flexBasis: 0, minWidth: 3 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  none: { opacity: 0.5 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  label: { flex: 1 },
  share: { minWidth: 42, textAlign: "right" },
});
