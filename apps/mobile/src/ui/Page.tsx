import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Connection } from "../household/Connection";
import { Txt } from "./Txt";
import { colors, GAP } from "./theme";

interface HeaderProps {
  title: string;
  text?: string;
  // On the right, such as a button to add something.
  action?: ReactNode;
}

export function PageHeader({ title, text, action }: HeaderProps) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top }}>
      <Connection />
      <View style={styles.header}>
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

export const Page = ({ children, ...header }: HeaderProps & { children: ReactNode }) => (
  <View style={styles.page}>
    <PageHeader {...header} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {children}
    </ScrollView>
  </View>
);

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
  content: { paddingHorizontal: GAP, paddingBottom: 28, gap: GAP },
});
