import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { type ReactNode, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { StoreApi } from "zustand/vanilla";
import { BESIDE_IMAGE, Divider } from "../ui/Card";
import { FAB_ROOM } from "../ui/Fab";
import { PAGE_END } from "../ui/Page";
import { Txt } from "../ui/Txt";
import { colors, GAP } from "../ui/theme";
import { type Dated, dayTitle, itemsOf, type ListItem } from "./days";

interface Props<R extends Dated> {
  // In the order they show, with those of a day after each other.
  rows: readonly R[];
  renderRow: (row: R) => ReactNode;
  // What scrolls along above and below the rows.
  header?: ReactNode;
  footer?: ReactNode;
  // In place of the rows.
  empty: ReactNode;
  // Goes back to the top when it changes, such as how the rows are filtered.
  view?: StoreApi<object>;
  // Where the lines between rows start.
  inset?: number;
  hasFab?: boolean;
  // Room for the phone's own bar.
  bottom?: number;
}

const RADIUS = 20;

// Rows under the day they're on. Each day has a card.
export function DatedList<R extends Dated>(props: Props<R>) {
  const { rows, renderRow, header, footer, empty, view } = props;
  const { inset = BESIDE_IMAGE, hasFab = false, bottom = 0 } = props;
  const [toTopOnChange] = useState(() => (list: FlashListRef<ListItem<R>> | null) => {
    if (!list || !view) return;
    return view.subscribe(() => list.scrollToOffset({ offset: 0, animated: false }));
  });
  const items = useMemo(() => itemsOf(rows), [rows]);
  return (
    <FlashList
      ref={toTopOnChange}
      data={items}
      // Otherwise something new at the top is out of sight, above what was there.
      maintainVisibleContentPosition={{ disabled: true }}
      keyExtractor={({ key }) => key}
      getItemType={({ is }) => is}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{
        paddingHorizontal: GAP,
        paddingTop: GAP,
        paddingBottom: (hasFab ? FAB_ROOM : PAGE_END) + bottom,
      }}
      ListHeaderComponent={header ? <View style={styles.header}>{header}</View> : null}
      ListFooterComponent={footer ? <View style={styles.footer}>{footer}</View> : null}
      ListEmptyComponent={<View style={styles.empty}>{empty}</View>}
      renderItem={({ item }) =>
        item.is === "day" ? (
          <Txt style={styles.day} accessibilityRole="header">
            {dayTitle(item.date)}
          </Txt>
        ) : (
          <View style={[styles.row, item.isFirst && styles.first, item.isLast && styles.last]}>
            {!item.isFirst && <Divider inset={inset} />}
            {renderRow(item.row)}
          </View>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: 14 },
  footer: { paddingTop: 22 },
  empty: { paddingTop: GAP },
  day: {
    paddingTop: 20,
    paddingBottom: 8,
    paddingHorizontal: 4,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    color: colors.text2,
  },
  row: { overflow: "hidden", backgroundColor: colors.surface, borderCurve: "continuous" },
  first: { borderTopLeftRadius: RADIUS, borderTopRightRadius: RADIUS },
  last: { borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS },
});
