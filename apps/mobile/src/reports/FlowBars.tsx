import type { Currency } from "@moneymap/client/lib/money";
import { amountText } from "@moneymap/client/overview/summary";
import { flowsIn } from "@moneymap/client/reports/flows";
import type { Period, Pivot } from "@moneymap/client/reports/pivot";
import { Pressable, StyleSheet, View } from "react-native";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

interface Props {
  bars: readonly Period[];
  pivot: Pivot;
  home: Currency;
  pickedId: string | null;
  onPick: (id: string) => void;
}

const HEIGHT = 128;
// With more months, each letter is too close to the next.
const MOST_LETTERS = 14;

function labelOf({ id, label }: Period, bars: readonly Period[]): string {
  if (id.length === 4) return id;
  if (bars.length <= MOST_LETTERS) return label.slice(0, 1);
  return id.endsWith("-01") || id === bars[0]?.id ? `’${id.slice(2, 4)}` : "";
}

// What came in and went out, beside each other. Each can be picked to see only that month or year.
export function FlowBars({ bars, pivot, home, pickedId, onPick }: Props) {
  const flows = bars.map((bar) => ({ bar, ...flowsIn(pivot, bar) }));
  const most = Math.max(1, ...flows.flatMap(({ cameIn, wentOut }) => [cameIn, wentOut]));
  const heightOf = (cents: number) => (Math.max(0, cents) / most) * HEIGHT;
  return (
    <View style={styles.chart}>
      {flows.map(({ bar, cameIn, wentOut }) => {
        const isOn = bar.id === pickedId;
        const isFaded = pickedId !== null && !isOn;
        return (
          <Pressable
            key={bar.id}
            accessibilityRole="button"
            accessibilityState={{ selected: isOn }}
            accessibilityLabel={`${bar.label}: ${amountText(cameIn, home)} came in, ${amountText(wentOut, home)} went out`}
            style={styles.column}
            onPress={() => onPick(bar.id)}
          >
            <View style={[styles.bars, isFaded && styles.faded]}>
              <View style={[styles.bar, { height: heightOf(cameIn) }]} />
              <View style={[styles.bar, styles.out, { height: heightOf(wentOut) }]} />
            </View>
            <Txt
              look="small"
              color={isOn ? colors.text : colors.text3}
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
              style={[styles.label, isOn && styles.labelOn]}
            >
              {labelOf(bar, bars)}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { flexDirection: "row", paddingTop: 4, paddingHorizontal: 10, paddingBottom: 8 },
  column: { flex: 1, alignItems: "center" },
  bars: {
    height: HEIGHT,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 1,
  },
  faded: { opacity: 0.35 },
  bar: {
    flexShrink: 1,
    width: "36%",
    maxWidth: 14,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    backgroundColor: colors.accent,
  },
  out: { backgroundColor: colors.out },
  label: { marginTop: 6, fontSize: 12.5 },
  labelOn: { fontWeight: "700" },
});
