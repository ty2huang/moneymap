import type { Ref } from "react";
import {
  type HostInstance,
  type StyleProp,
  StyleSheet,
  Text,
  type TextProps,
  type TextStyle,
} from "react-native";
import { colors } from "./theme";

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 21, color: colors.text },
  small: { fontSize: 13, lineHeight: 18, color: colors.text3 },
  label: { fontSize: 14, lineHeight: 19, color: colors.text2 },
  strong: { fontSize: 15, lineHeight: 21, color: colors.text, fontWeight: "600" },
  heading: { fontSize: 17, lineHeight: 23, color: colors.text, fontWeight: "700" },
  title: {
    fontSize: 24,
    lineHeight: 30,
    color: colors.text,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  // Digits of one width, so that amounts under each other line up.
  number: { fontVariant: ["tabular-nums"] },
});

export type TextLook = Exclude<keyof typeof styles, "number">;

interface Props extends TextProps {
  ref?: Ref<HostInstance>;
  look?: TextLook;
  isNumber?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
}

export const Txt = ({ look = "body", isNumber, color, style, ...rest }: Props) => (
  <Text
    style={[styles[look], isNumber && styles.number, color ? { color } : null, style]}
    {...rest}
  />
);
