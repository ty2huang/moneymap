import { Pressable, StyleSheet, View } from "react-native";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props {
  label: string;
  text?: string;
  isOn: boolean;
  isDisabled?: boolean;
  testID?: string;
  onChange: (isOn: boolean) => void;
}

// A row to turn something on or off.
export const Toggle = ({ label, text, isOn, isDisabled = false, testID, onChange }: Props) => (
  <Pressable
    testID={testID}
    accessibilityRole="switch"
    accessibilityState={{ checked: isOn, disabled: isDisabled }}
    disabled={isDisabled}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    onPress={() => onChange(!isOn)}
  >
    <View style={styles.texts}>
      <Txt look="strong">{label}</Txt>
      {text && <Txt look="small">{text}</Txt>}
    </View>
    <View style={[styles.track, isOn && styles.on, isDisabled && styles.disabled]}>
      <View style={styles.thumb} />
    </View>
  </Pressable>
);

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.surface2 },
  texts: { flex: 1 },
  track: {
    width: 48,
    height: 28,
    flexDirection: "row",
    padding: 3,
    borderRadius: 14,
    backgroundColor: "#8b9a95",
  },
  on: { justifyContent: "flex-end", backgroundColor: colors.accent },
  disabled: { opacity: 0.5 },
  thumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: "#ffffff" },
});
