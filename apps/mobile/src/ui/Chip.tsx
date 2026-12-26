import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { colors, GAP } from "./theme";

interface ChipProps {
  label: string;
  // What it chooses, such as "Account".
  what: string;
  isOn: boolean;
  icon?: IconName;
  onPress: () => void;
}

export const Chip = ({ label, what, isOn, icon = "chevronDown", onPress }: ChipProps) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={`${what}: ${label}`}
    hitSlop={4}
    style={({ pressed }) => [styles.chip, isOn && styles.on, pressed && styles.pressed]}
    onPress={onPress}
  >
    <Txt color={isOn ? colors.deep : colors.text2} numberOfLines={1} style={styles.text}>
      {label}
    </Txt>
    <Icon name={icon} size={15} color={isOn ? colors.deep : colors.text3} />
  </Pressable>
);

interface IconChipProps {
  icon: IconName;
  label: string;
  isOn?: boolean;
  onPress: () => void;
}

export const IconChip = ({ icon, label, isOn = false, onPress }: IconChipProps) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={4}
    style={({ pressed }) => [
      styles.chip,
      styles.square,
      isOn && styles.on,
      pressed && styles.pressed,
    ]}
    onPress={onPress}
  >
    <Icon name={icon} size={18} color={isOn ? colors.deep : colors.text2} />
  </Pressable>
);

// They go on past the edge of the page.
export const Chips = ({ children }: { children: ReactNode }) => (
  <View style={styles.bleed}>
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.chips}
    >
      {children}
    </ScrollView>
  </View>
);

const styles = StyleSheet.create({
  bleed: { marginHorizontal: -GAP },
  chips: { paddingHorizontal: GAP, paddingVertical: 4, gap: 8, alignItems: "center" },
  chip: {
    minHeight: 36,
    maxWidth: 240,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  square: { width: 44, justifyContent: "center", paddingLeft: 0, paddingRight: 0 },
  on: { backgroundColor: colors.accentSoft },
  pressed: { backgroundColor: colors.track },
  text: { flexShrink: 1, fontSize: 14, lineHeight: 19, fontWeight: "600" },
});
