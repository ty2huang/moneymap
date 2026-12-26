import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Connection } from "../household/Connection";
import { IconButton } from "./Button";
import { Txt } from "./Txt";
import { colors, GAP } from "./theme";

interface HeaderProps {
  title: string;
  text?: string;
  // On the right, such as a button to add something.
  action?: ReactNode;
  // For a page that was opened from another one.
  onBack?: () => void;
}

export function PageHeader({ title, text, action, onBack }: HeaderProps) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top }}>
      <Connection />
      <View style={styles.header}>
        {onBack && <IconButton icon="arrowLeft" label="Back" onPress={onBack} />}
        <View style={styles.titles}>
          <Txt look="title" accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>
            {title}
          </Txt>
          {text && <Txt look="label">{text}</Txt>}
        </View>
        {action}
      </View>
    </View>
  );
}

export function Page({ children, ...header }: HeaderProps & { children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  // The tabs, which the other pages have under them, leave room for the phone's own bar.
  const paddingBottom = 28 + (header.onBack ? bottom : 0);
  return (
    <View style={styles.page}>
      <PageHeader {...header} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom }]}
      >
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  header: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: GAP,
    paddingTop: 10,
    paddingBottom: 12,
  },
  titles: { flex: 1 },
  content: { paddingHorizontal: GAP, gap: GAP },
});
