import type { IconName } from "@moneymap/client/look/icons";
import { Children, Fragment, type ReactNode } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { type Hue, PLAIN, TEAL } from "./hues";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { card, colors } from "./theme";

interface CardProps {
  children: ReactNode;
  isPadded?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const Card = ({ children, isPadded = false, style }: CardProps) => (
  <View style={[card, styles.card, isPadded && styles.padded, style]}>{children}</View>
);

export const Divider = ({ inset = 0 }: { inset?: number }) => (
  <View style={[styles.divider, { marginLeft: inset }]} />
);

// What's beside a row's image, and so where the lines between rows start.
export const BESIDE_IMAGE = 68;

interface RowsProps {
  children: ReactNode;
  // Where the lines between them start.
  inset?: number;
}

// Rows with a line between each two.
export const Rows = ({ children, inset = BESIDE_IMAGE }: RowsProps) => (
  <Card>
    {Children.toArray(children).map((row, i) => (
      // Children.toArray gives each of them a key, but this list has no state of its own.
      <Fragment key={i}>
        {i > 0 && <Divider inset={inset} />}
        {row}
      </Fragment>
    ))}
  </Card>
);

interface PartProps {
  title: string;
  // On the right of the title, such as a total or a link.
  aside?: ReactNode;
  children: ReactNode;
}

// A part of a page, with its title above it.
export const Part = ({ title, aside, children }: PartProps) => (
  <View style={styles.part}>
    <View style={styles.partHeader}>
      <Txt look="heading" accessibilityRole="header" style={styles.partTitle}>
        {title}
      </Txt>
      {aside}
    </View>
    {children}
  </View>
);

interface TileProps {
  icon: IconName;
  hue?: Hue;
  size?: number;
}

export const Tile = ({ icon, hue = PLAIN, size = 40 }: TileProps) => (
  <View
    style={[
      styles.tile,
      { width: size, height: size, borderRadius: size * 0.32, backgroundColor: hue.back },
    ]}
  >
    <Icon name={icon} size={size / 2} color={hue.ink} />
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
    <Tile icon={icon} hue={TEAL} size={56} />
    <Txt look="heading" style={styles.emptyTitle}>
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
  padded: { padding: 16 },
  divider: { height: 1, backgroundColor: colors.border },
  part: { gap: 8 },
  partHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 4,
  },
  partTitle: { flexShrink: 1 },
  tile: { alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  empty: { padding: 28, alignItems: "center", gap: 6 },
  emptyTitle: { marginTop: 8, textAlign: "center" },
  emptyActions: { marginTop: 14, flexDirection: "row" },
  centered: { textAlign: "center" },
});
