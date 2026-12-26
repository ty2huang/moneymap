import { type Currency, sumTexts, type Total } from "@moneymap/client/lib/money";
import { StyleSheet, View } from "react-native";
import { Txt } from "./Txt";

export interface Sum {
  label: string;
  // One for each currency that can't be added to the others.
  texts: readonly string[];
  color?: string;
}

export const sumsOf = (
  totals: readonly Total[],
  home: Currency,
  // By label.
  colors: Readonly<Record<string, string>> = {},
): Sum[] =>
  totals.map(({ label, amounts }) => {
    const color = colors[label];
    return { label, texts: sumTexts(amounts, home), ...(color && { color }) };
  });

// A few totals beside each other.
export const Sums = ({ sums }: { sums: readonly Sum[] }) => (
  <View style={styles.sums}>
    {sums.map(({ label, texts, color }) => (
      <View key={label} style={styles.sum} accessible>
        <Txt look="small">{label}</Txt>
        {texts.map((text) => (
          <Txt
            key={text}
            look="heading"
            isNumber
            color={color}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {text}
          </Txt>
        ))}
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  sums: { flexDirection: "row", gap: 10, paddingHorizontal: 4 },
  // A long amount takes the room that a short one leaves.
  sum: { flexGrow: 1, flexShrink: 1 },
});
