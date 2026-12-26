import { Pressable, StyleSheet } from "react-native";
import { Icon } from "./Icon";
import { colors } from "./theme";

interface Props {
  label: string;
  // Under it, such as the phone's own bar.
  bottom?: number;
  onPress: () => void;
}

// How much room a page needs under its last row, so that the button doesn't cover it.
export const FAB_ROOM = 92;

export const Fab = ({ label, bottom = 0, onPress }: Props) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={({ pressed }) => [styles.fab, { bottom: bottom + 16 }, pressed && styles.pressed]}
  >
    <Icon name="plus" size={27} color="#ffffff" />
  </Pressable>
);

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    right: 16,
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    borderCurve: "continuous",
    backgroundColor: colors.accent,
    boxShadow: "0 8px 20px -4px rgba(10, 74, 67, 0.45)",
  },
  pressed: { backgroundColor: colors.accentPressed },
});
