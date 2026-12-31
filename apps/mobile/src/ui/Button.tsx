import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { colors } from "./theme";

type Look = "primary" | "soft" | "secondary" | "ghost" | "danger" | "onDeep";

interface Props {
  label: string;
  look?: Look;
  icon?: IconName;
  // In place of an icon of the app's own.
  image?: ReactNode;
  isDisabled?: boolean;
  testID?: string;
  onPress: () => void;
}

const INKS: Record<Look, string> = {
  primary: "#ffffff",
  soft: colors.deep,
  secondary: colors.text,
  ghost: colors.accent,
  danger: colors.danger,
  onDeep: colors.text,
};
const BACKS: Record<Look, [back: string, pressed: string]> = {
  primary: [colors.accent, colors.accentPressed],
  soft: [colors.accentSoft, "#c9e4dc"],
  secondary: ["#dfe9e5", "#cddad5"],
  ghost: ["transparent", colors.surface3],
  danger: [colors.downSoft, "#f9d8cc"],
  onDeep: ["#ffffff", colors.onDeep],
};

export const Button = ({
  label,
  look = "primary",
  icon,
  image,
  isDisabled,
  testID,
  onPress,
}: Props) => (
  <Pressable
    testID={testID}
    accessibilityRole="button"
    disabled={isDisabled}
    onPress={onPress}
    style={({ pressed }) => [
      styles.button,
      { backgroundColor: BACKS[look][pressed ? 1 : 0] },
      isDisabled && styles.disabled,
    ]}
  >
    {image ?? (icon && <Icon name={icon} size={19} color={INKS[look]} />)}
    <Txt look="strong" color={INKS[look]} numberOfLines={1} style={styles.text}>
      {label}
    </Txt>
  </Pressable>
);

interface IconButtonProps {
  icon: IconName;
  label: string;
  color?: string;
  // Puts it on a circle of its own.
  isFilled?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
}

export const IconButton = (props: IconButtonProps) => {
  const { icon, label, color = colors.text, isFilled = false, isDisabled, onPress } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.icon,
        isFilled && styles.filled,
        pressed && styles.iconPressed,
        isDisabled && styles.disabled,
      ]}
    >
      <Icon name={icon} size={22} color={color} />
    </Pressable>
  );
};

interface LinkProps {
  label: string;
  // For a screen reader, if the label isn't clear without what's around it.
  spoken?: string;
  isDisabled?: boolean;
  onPress: () => void;
}

export const TextLink = ({ label, spoken, isDisabled, onPress }: LinkProps) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={spoken ?? label}
    hitSlop={12}
    disabled={isDisabled}
    onPress={onPress}
    style={({ pressed }) => pressed && styles.linkPressed}
  >
    <Txt color={colors.accent} style={styles.link}>
      {label}
    </Txt>
  </Pressable>
);

export const ButtonRow = ({ children }: { children: ReactNode }) => (
  <View style={styles.row}>{children}</View>
);

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 16,
    borderCurve: "continuous",
    flexGrow: 1,
    flexShrink: 1,
  },
  text: { flexShrink: 1 },
  disabled: { opacity: 0.5 },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  filled: { backgroundColor: colors.surface3 },
  iconPressed: { backgroundColor: colors.borderStrong },
  row: { flexDirection: "row", gap: 10 },
  link: { fontWeight: "600" },
  linkPressed: { opacity: 0.6 },
});
