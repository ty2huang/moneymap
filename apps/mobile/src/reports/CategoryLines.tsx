import type { Currency } from "@moneymap/client/lib/money";
import type { IconName } from "@moneymap/client/look/icons";
import { amountText } from "@moneymap/client/overview/summary";
import type { PivotRow } from "@moneymap/client/reports/pivot";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useHouseholdState } from "../household/household";
import { Bar } from "../ui/Bar";
import { BESIDE_IMAGE, Rows, Tile } from "../ui/Card";
import { lookOf, SLATE } from "../ui/hues";
import { Chevron } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import type { Line } from "./view";

interface Props {
  // Highest first.
  lines: readonly Line[];
  home: Currency;
  hasBars: boolean;
  // For the line with what isn't in a category.
  otherIcon: IconName;
  canOpen: (row: PivotRow) => boolean;
  // Shows what's behind an amount.
  onOpen: (row: PivotRow) => void;
}

const FEW = 7;

export function CategoryLines({ lines, home, hasBars, otherIcon, canOpen, onOpen }: Props) {
  const categories = useHouseholdState((s) => s.records.category);
  const [isWhole, setIsWhole] = useState(false);
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const most = Math.max(1, ...lines.map(({ amount }) => amount));
  // Hiding a single one would take as much room as the button to show it.
  const shown = isWhole || lines.length <= FEW + 1 ? lines : lines.slice(0, FEW);
  const rest = lines.length - shown.length;

  function toggle(id: string) {
    const next = new Set(openIds);
    if (!next.delete(id)) next.add(id);
    setOpenIds(next);
  }

  return (
    <Rows>
      {shown.map(({ row, amount, lines: subs }) => {
        const category = categories.get(row.id);
        const look = row.level === "section" ? { icon: otherIcon, hue: SLATE } : lookOf(category);
        const isOpen = openIds.has(row.id);
        const isTappable = subs.length > 0 || canOpen(row);
        return (
          <View key={row.id}>
            <Pressable
              accessibilityRole={isTappable ? "button" : "text"}
              {...(subs.length > 0 && { accessibilityState: { expanded: isOpen } })}
              disabled={!isTappable}
              style={({ pressed }) => [styles.line, pressed && styles.pressed]}
              onPress={() => (subs.length ? toggle(row.id) : onOpen(row))}
            >
              <Tile {...look} size={38} />
              <View style={styles.main}>
                <View style={styles.texts}>
                  <Txt look="strong" numberOfLines={1} style={styles.name}>
                    {nameOf(row)}
                  </Txt>
                  <Txt look="strong" isNumber>
                    {amountText(amount, home)}
                  </Txt>
                </View>
                {hasBars && <Bar share={amount / most} height={6} color={look.hue.ink} />}
              </View>
              {isTappable && (
                <View style={isOpen && styles.turned}>
                  <Chevron isDown={subs.length > 0} />
                </View>
              )}
            </Pressable>
            {isOpen && subs.length > 0 && (
              <View style={styles.subs}>
                {subs.map((sub) => (
                  <Sub
                    key={sub.row.id}
                    name={nameOf(sub.row)}
                    text={amountText(sub.amount, home)}
                    onPress={canOpen(sub.row) ? () => onOpen(sub.row) : undefined}
                  />
                ))}
                {canOpen(row) && (
                  <Sub name="See them all" isLink text="" onPress={() => onOpen(row)} />
                )}
              </View>
            )}
          </View>
        );
      })}
      {rest > 0 && (
        <Pressable
          accessibilityRole="button"
          style={({ pressed }) => [styles.more, pressed && styles.pressed]}
          onPress={() => setIsWhole(true)}
        >
          <Txt look="strong" color={colors.accent}>
            Show {rest} more
          </Txt>
        </Pressable>
      )}
    </Rows>
  );
}

// The web app's table says "(Blanks)" for these, like its column filters.
const nameOf = ({ id, label, level }: PivotRow) => {
  if (!id.endsWith(":blank")) return label;
  return level === "sub" ? "No subcategory" : "No category";
};

interface SubProps {
  name: string;
  text: string;
  isLink?: boolean;
  onPress?: (() => void) | undefined;
}

const Sub = ({ name, text, isLink = false, onPress }: SubProps) => (
  <Pressable
    accessibilityRole={onPress ? "button" : "text"}
    disabled={!onPress}
    style={({ pressed }) => [styles.sub, pressed && styles.subPressed]}
    onPress={onPress}
  >
    <Txt
      look="label"
      color={isLink ? colors.accent : undefined}
      numberOfLines={1}
      style={[styles.name, isLink && styles.link]}
    >
      {name}
    </Txt>
    <Txt isNumber style={styles.subAmount}>
      {text}
    </Txt>
  </Pressable>
);

const styles = StyleSheet.create({
  line: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.surface2 },
  main: { flex: 1, gap: 5 },
  texts: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  name: { flex: 1 },
  turned: { transform: [{ rotate: "180deg" }] },
  subs: { paddingVertical: 4, backgroundColor: colors.surface2 },
  sub: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: BESIDE_IMAGE,
    paddingRight: 48,
  },
  subPressed: { backgroundColor: colors.surface3 },
  subAmount: { fontWeight: "500" },
  link: { fontWeight: "600" },
  more: { minHeight: 48, alignItems: "center", justifyContent: "center" },
});
