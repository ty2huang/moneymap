import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { colors } from "./theme";

type Look = "primary" | "secondary" | "ghost" | "danger";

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
  secondary: colors.text,
  ghost: colors.text2,
  danger: colors.danger,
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
      styles[look],
      pressed && (look === "primary" ? styles.primaryPressed : styles.pressed),
      isDisabled && styles.disabled,
    ]}
  >
    {image ?? (icon && <Icon name={icon} size={18} color={INKS[look]} />)}
    <Txt look="strong" color={INKS[look]} numberOfLines={1}>
      {label}
    </Txt>
  </Pressable>
);

interface IconButtonProps {
  icon: IconName;
  label: string;
  color?: string;
  isDisabled?: boolean;
  onPress: () => void;
}

export const IconButton = (props: IconButtonProps) => {
  const { icon, label, color = colors.text2, isDisabled, onPress } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={isDisabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.icon,
        pressed && styles.pressed,
        isDisabled && styles.disabled,
      ]}
    >
      <Icon name={icon} color={color} />
    </Pressable>
  );
};

interface LinkProps {
  label: string;
  isDisabled?: boolean;
  onPress: () => void;
}

export const TextLink = ({ label, isDisabled, onPress }: LinkProps) => (
  <Pressable accessibilityRole="link" hitSlop={10} disabled={isDisabled} onPress={onPress}>
    <Txt look="label" color={colors.accent} style={styles.link}>
      {label}
    </Txt>
  </Pressable>
);

export const ButtonRow = ({ children }: { children: ReactNode }) => (
  <View style={styles.row}>{children}</View>
);

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 10,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: "transparent",
    flexGrow: 1,
    flexShrink: 1,
  },
  primary: { backgroundColor: colors.accent },
  primaryPressed: { backgroundColor: colors.accentPressed },
  secondary: { backgroundColor: colors.surface, borderColor: colors.borderStrong },
  ghost: {},
  danger: { backgroundColor: colors.surface, borderColor: "#f1c0ba" },
  pressed: { backgroundColor: colors.surface3 },
  disabled: { opacity: 0.5 },
  icon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  row: { flexDirection: "row", gap: 10 },
  link: { textDecorationLine: "underline" },
});
