import type { Page } from "@moneymap/client/data/model";
import type { IconName } from "@moneymap/client/look/icons";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { showPage } from "../../household/page";
import { Icon } from "../../ui/Icon";
import { colors } from "../../ui/theme";

const BAR_HEIGHT = 56;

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
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        tabBarItemStyle: { paddingHorizontal: 0 },
        tabBarStyle: {
          height: BAR_HEIGHT + bottom,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      }}
    >
      {TABS.map(({ name, title, icon, page }) => (
        <Tabs.Screen
          key={name}
          name={name}
          listeners={{ focus: () => showPage(page) }}
          options={{
            title,
            tabBarButtonTestID: `${title} tab`,
            tabBarIcon: ({ color }) => <Icon name={icon} size={23} color={color as string} />,
          }}
        />
      ))}
    </Tabs>
  );
}
