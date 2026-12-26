import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Connection } from "../household/Connection";
import { IconButton } from "./Button";
import { FAB_ROOM } from "./Fab";
import { Txt } from "./Txt";
import { colors, GAP, PART_GAP } from "./theme";

interface HeaderProps {
  title: string;
  // On the right, such as a button to edit it.
  action?: ReactNode;
  // For a page that was opened from another one.
  onBack?: () => void;
}

export function PageHeader({ title, action, onBack }: HeaderProps) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top }}>
      <Connection />
      <View style={[styles.header, onBack && styles.opened]}>
        {onBack && <IconButton icon="arrowLeft" label="Back" onPress={onBack} />}
        <Txt
          look={onBack ? "subtitle" : "title"}
          accessibilityRole="header"
          numberOfLines={1}
          style={styles.title}
        >
          {title}
        </Txt>
        {action}
      </View>
    </View>
  );
}

interface TabsProps<K extends string> {
  tabs: readonly { key: K; label: string }[];
  open: K;
  onOpen: (key: K) => void;
}

// The pages that share a header.
export const PageTabs = <K extends string>({ tabs, open, onOpen }: TabsProps<K>) => (
  <View style={styles.tabBar} accessibilityRole="tablist">
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tabs}
    >
      {tabs.map(({ key, label }) => (
        <Pressable
          key={key}
          testID={`${label} page`}
          accessibilityRole="tab"
          accessibilityState={{ selected: key === open }}
          style={[styles.tab, key === open && styles.tabOn]}
          onPress={() => onOpen(key)}
        >
          <Txt color={key === open ? colors.accent : colors.text3} style={styles.tabText}>
            {label}
          </Txt>
        </Pressable>
      ))}
    </ScrollView>
  </View>
);

interface BodyProps {
  children: ReactNode;
  // Has a Fab over it.
  hasFab?: boolean;
  // Room for the phone's own bar, which the tabs otherwise leave.
  bottom?: number;
}

export const PageBody = ({ children, hasFab = false, bottom = 0 }: BodyProps) => (
  <ScrollView
    keyboardShouldPersistTaps="handled"
    contentContainerStyle={[
      styles.content,
      { paddingBottom: (hasFab ? FAB_ROOM : PAGE_END) + bottom },
    ]}
  >
    {children}
  </ScrollView>
);

export const PAGE_END = 28;

interface ListProps {
  children: ReactNode;
  fab?: ReactNode;
}

// One of the pages that share a header.
export const ListPage = ({ children, fab }: ListProps) => (
  <View style={styles.list}>
    <PageBody hasFab={Boolean(fab)}>{children}</PageBody>
    {fab}
  </View>
);

interface PageProps extends HeaderProps {
  children: ReactNode;
  fab?: ReactNode;
}

export function Page({ children, fab, ...header }: PageProps) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={styles.page}>
      <PageHeader {...header} />
      <PageBody hasFab={Boolean(fab)} bottom={header.onBack ? bottom : 0}>
        {children}
      </PageBody>
      {fab}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  list: { flex: 1 },
  header: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 20,
    paddingRight: 8,
  },
  opened: { gap: 4, paddingLeft: 8 },
  title: { flex: 1 },
  tabBar: { borderBottomWidth: 1, borderBottomColor: colors.borderStrong },
  tabs: { gap: 24, paddingHorizontal: 20 },
  tab: {
    minHeight: 46,
    justifyContent: "center",
    paddingTop: 3,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: colors.accent },
  tabText: { fontWeight: "600" },
  content: { paddingHorizontal: GAP, paddingTop: GAP, gap: PART_GAP },
});
