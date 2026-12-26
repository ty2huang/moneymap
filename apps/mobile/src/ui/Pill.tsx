import { StyleSheet, View } from "react-native";
import { AMBER, GREEN, type Hue, TEAL } from "./hues";
import { Txt } from "./Txt";
import { colors } from "./theme";

const TONES = {
  good: GREEN,
  warning: AMBER,
  accent: TEAL,
  down: { back: colors.downSoft, ink: colors.down },
} satisfies Record<string, Hue>;
export type Tone = keyof typeof TONES;

interface Props {
  // Between them is where it can go on in another line, because an amount shouldn't be broken in the middle.
  parts: readonly string[];
  tone: Tone;
  isLarge?: boolean;
}

export const Pill = ({ parts, tone, isLarge = false }: Props) => (
  <View style={[styles.pill, isLarge && styles.large, { backgroundColor: TONES[tone].back }]}>
    {parts.map((part) => (
      <Txt
        key={part}
        isNumber
        color={TONES[tone].ink}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.text, isLarge && styles.largeText]}
      >
        {part}
      </Txt>
    ))}
  </View>
);

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 3,
    maxWidth: "100%",
    paddingHorizontal: 9,
    paddingVertical: 1,
    borderRadius: 11,
  },
  large: { paddingHorizontal: 11, paddingVertical: 4, borderRadius: 14 },
  text: { flexShrink: 1, fontSize: 12.5, lineHeight: 18, fontWeight: "600" },
  largeText: { fontSize: 14, lineHeight: 19 },
});
