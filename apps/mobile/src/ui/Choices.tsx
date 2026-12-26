import { Pressable, StyleSheet, View } from "react-native";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props<K extends string | null> {
  label: string;
  options: readonly { key: K; label: string }[];
  // One that isn't among the options leaves them all off.
  value: K;
  onChoose: (key: K) => void;
}

// A few to choose one from, with all of them in sight.
export const Choices = <K extends string | null>(props: Props<K>) => {
  const { label, options, value, onChoose } = props;
  return (
    <View style={styles.choices}>
      <Txt look="strong" style={styles.label}>
        {label}
      </Txt>
      <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => {
          const isOn = option.key === value;
          return (
            <Pressable
              key={option.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: isOn }}
              style={({ pressed }) => [
                styles.option,
                isOn && styles.on,
                pressed && !isOn && styles.pressed,
              ]}
              onPress={() => onChoose(option.key)}
            >
              <Txt color={isOn ? "#ffffff" : colors.text2} style={styles.text}>
                {option.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  choices: { gap: 8 },
  label: { paddingHorizontal: 4, fontSize: 15 },
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 15,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  on: { backgroundColor: colors.accent },
  pressed: { backgroundColor: colors.track },
  text: { fontWeight: "600" },
});
