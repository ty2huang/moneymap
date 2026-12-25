import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { card, colors } from "./theme";

export const Card = ({
  children,
  isPadded = false,
}: {
  children: ReactNode;
  isPadded?: boolean;
}) => <View style={[card, styles.card, isPadded && styles.padded]}>{children}</View>;

export const Divider = () => <View style={styles.divider} />;

interface HeaderProps {
  title: string;
  text?: string;
}

export const CardHeader = ({ title, text }: HeaderProps) => (
  <View style={styles.header}>
    <Txt look="heading" accessibilityRole="header">
      {title}
    </Txt>
    {text && <Txt look="small">{text}</Txt>}
  </View>
);

export const Tile = ({ icon, color = colors.text2 }: { icon: IconName; color?: string }) => (
  <View style={styles.tile}>
    <Icon name={icon} size={18} color={color} />
  </View>
);

interface EmptyProps {
  icon: IconName;
  title: string;
  text: string;
  children?: ReactNode;
}

export const Empty = ({ icon, title, text, children }: EmptyProps) => (
  <View style={[card, styles.empty]}>
    <View style={styles.emptyIcon}>
      <Icon name={icon} size={24} color={colors.accent} />
    </View>
    <Txt look="heading" style={styles.centered}>
      {title}
    </Txt>
    <Txt look="label" style={styles.centered}>
      {text}
    </Txt>
    {children && <View style={styles.emptyActions}>{children}</View>}
  </View>
);

const styles = StyleSheet.create({
  card: { overflow: "hidden" },
  padded: { padding: 18 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  header: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6, gap: 1 },
  tile: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderCurve: "continuous",
    backgroundColor: colors.surface3,
  },
  empty: { padding: 28, alignItems: "center", gap: 6 },
  emptyIcon: {
    width: 52,
    height: 52,
    marginBottom: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderCurve: "continuous",
    backgroundColor: colors.accentSoft,
  },
  emptyActions: { marginTop: 14, flexDirection: "row" },
  centered: { textAlign: "center" },
});
