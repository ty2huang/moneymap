import type { Ref } from "react";
import {
  type HostInstance,
  type StyleProp,
  StyleSheet,
  Text,
  type TextProps,
  type TextStyle,
} from "react-native";
import { colors, FONT } from "./theme";

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 21, color: colors.text },
  small: { fontSize: 13.5, lineHeight: 18, color: colors.text3 },
  label: { fontSize: 15, lineHeight: 21, color: colors.text2 },
  strong: { fontSize: 16, lineHeight: 22, color: colors.text, fontWeight: "600" },
  heading: { fontSize: 17, lineHeight: 23, color: colors.text, fontWeight: "700" },
  subtitle: {
    fontSize: 20,
    lineHeight: 26,
    color: colors.text,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    color: colors.text,
    fontWeight: "700",
    letterSpacing: -0.5,
  },
  amount: {
    fontSize: 34,
    lineHeight: 40,
    color: colors.text,
    fontWeight: "700",
    letterSpacing: -1,
  },
  // Digits of one width, so that amounts under each other line up.
  number: { fontVariant: ["tabular-nums"] },
  font: { fontFamily: FONT },
});

export type TextLook = Exclude<keyof typeof styles, "number" | "font">;

interface Props extends TextProps {
  ref?: Ref<HostInstance>;
  look?: TextLook;
  isNumber?: boolean;
  color?: string | undefined;
  style?: StyleProp<TextStyle>;
}

export const Txt = ({ look = "body", isNumber, color, style, ...rest }: Props) => (
  <Text
    style={[styles.font, styles[look], isNumber && styles.number, color ? { color } : null, style]}
    {...rest}
  />
);
