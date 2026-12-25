import { Pressable, StyleSheet } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props {
  // What it adds, such as "account".
  what: string;
  onPress: () => void;
}

export const AddButton = ({ what, onPress }: Props) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={`Add ${what}`}
    hitSlop={4}
    style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    onPress={onPress}
  >
    <Icon name="plus" size={18} color="#ffffff" />
    <Txt look="label" color="#ffffff" style={styles.text}>
      Add
    </Txt>
  </Pressable>
);

const styles = StyleSheet.create({
  button: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: colors.accent,
  },
  pressed: { backgroundColor: colors.accentPressed },
  text: { fontWeight: "600" },
});
