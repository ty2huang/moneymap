import type { Page } from "@moneymap/client/data/model";
import type { IconName } from "@moneymap/client/look/icons";
import { Tabs } from "expo-router";
import { Platform, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showPage } from "../../household/page";
import { Icon } from "../../ui/Icon";
import { Txt } from "../../ui/Txt";
import { colors } from "../../ui/theme";

const BAR_HEIGHT = 56;
// With the phone's largest text, four labels don't fit beside each other. Their icons stay as they are too.
const LARGEST_LABEL = 1.2;

const TABS: { name: string; title: string; icon: IconName; page: Page | null }[] = [
  { name: "index", title: "Overview", icon: "grid", page: "overview" },
  { name: "transactions", title: "Transactions", icon: "list", page: "transactions" },
  { name: "accounts", title: "Accounts", icon: "wallet", page: "accounts" },
  { name: "more", title: "More", icon: "menu", page: null },
];

export default function TabsLayout() {
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.text3,
        tabBarItemStyle: { paddingHorizontal: 0 },
        tabBarStyle: {
          height: BAR_HEIGHT + bottom,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      }}
    >
      {TABS.map(({ name, title, icon, page }, i) => (
        <Tabs.Screen
          key={name}
          name={name}
          listeners={{ focus: () => showPage(page) }}
          options={{
            title,
            // Expo only has VoiceOver say this for labels that are plain text.
            ...(Platform.OS === "ios" && {
              tabBarAccessibilityLabel: `${title}, tab, ${i + 1} of ${TABS.length}`,
            }),
            tabBarButtonTestID: `${title} tab`,
            tabBarLabel: ({ color }) => (
              <Txt
                color={color as string}
                style={styles.label}
                numberOfLines={1}
                maxFontSizeMultiplier={LARGEST_LABEL}
              >
                {title}
              </Txt>
            ),
            tabBarIcon: ({ color }) => <Icon name={icon} size={23} color={color as string} />,
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({ label: { fontSize: 11, lineHeight: 15, fontWeight: "600" } });
