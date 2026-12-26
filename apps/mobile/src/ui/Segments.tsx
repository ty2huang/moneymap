import { Pressable, StyleSheet, View } from "react-native";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props<K extends string> {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}

export const Segments = <K extends string>({ options, value, onChange }: Props<K>) => (
  <View style={styles.segments} accessibilityRole="radiogroup">
    {options.map(({ key, label }) => (
      <Pressable
        key={key}
        accessibilityRole="radio"
        accessibilityState={{ checked: key === value }}
        style={[styles.segment, key === value && styles.on]}
        onPress={() => onChange(key)}
      >
        <Txt
          color={key === value ? colors.text : colors.text2}
          style={styles.text}
          numberOfLines={1}
        >
          {label}
        </Txt>
      </Pressable>
    ))}
  </View>
);

const styles = StyleSheet.create({
  segments: {
    flexDirection: "row",
    gap: 2,
    padding: 4,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: colors.track,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: 12,
    borderCurve: "continuous",
  },
  text: { fontWeight: "600" },
  on: { backgroundColor: colors.surface },
});
