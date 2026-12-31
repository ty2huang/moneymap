import type { IconName } from "@moneymap/client/look/icons";
import { Tabs } from "expo-router";
import { Platform, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBackupsFail } from "../../backups/useBackupsFail";
import { useHouseholdDetails } from "../../cloud/householdDetails";
import { useLinked } from "../../cloud/useDevices";
import { useHousehold } from "../../household/household";
import { Icon } from "../../ui/Icon";
import { Txt } from "../../ui/Txt";
import { colors } from "../../ui/theme";

const BAR_HEIGHT = 66;
// With the phone's largest text, the labels don't fit beside each other. Their icons stay as they are too.
const LARGEST_LABEL = 1.15;

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: "index", title: "Overview", icon: "grid" },
  { name: "activity", title: "Activity", icon: "list" },
  { name: "balances", title: "Balances", icon: "wallet" },
  { name: "reports", title: "Reports", icon: "bars" },
  { name: "setup", title: "Setup", icon: "sliders" },
];

export default function TabsLayout() {
  const { bottom } = useSafeAreaInsets();
  const devices = useLinked().linked.approvals.length;
  const people = useHouseholdDetails(useHousehold().id).data?.joinRequests.length ?? 0;
  const waiting = devices + people;
  const backupsFail = useBackupsFail();
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.deep,
        tabBarInactiveTintColor: colors.text3,
        tabBarItemStyle: { paddingHorizontal: 0, paddingTop: 2 },
        tabBarIconStyle: styles.icon,
        tabBarStyle: {
          height: BAR_HEIGHT + bottom,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      }}
    >
      {TABS.map(({ name, title, icon }, i) => {
        const news = [
          waiting > 0 && `${waiting} waiting`,
          backupsFail && "backups aren’t working",
        ].filter(Boolean);
        const hasNews = name === "setup" && news.length > 0;
        const label = hasNews ? [title, ...news].join(", ") : title;
        return (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              ...(hasNews && { tabBarAccessibilityLabel: label }),
              // Expo only has VoiceOver say this for labels that are plain text.
              ...(Platform.OS === "ios" && {
                tabBarAccessibilityLabel: `${label}, tab, ${i + 1} of ${TABS.length}`,
              }),
              tabBarButtonTestID: `${title} tab`,
              tabBarLabel: ({ focused, color }) => (
                <Txt
                  color={color as string}
                  style={[styles.label, focused && styles.labelOn]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={LARGEST_LABEL}
                >
                  {title}
                </Txt>
              ),
              tabBarIcon: ({ focused, color }) => (
                <View style={[styles.pill, focused && styles.pillOn]}>
                  <Icon name={icon} size={22} color={color as string} />
                  {hasNews && <View style={styles.dot} />}
                </View>
              ),
            }}
          />
        );
      })}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: { width: 58, height: 31 },
  pill: {
    width: 58,
    height: 31,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  pillOn: { backgroundColor: colors.accentSoft },
  dot: {
    position: "absolute",
    top: 1,
    right: 12,
    width: 10,
    height: 10,
    borderWidth: 2,
    borderColor: colors.surface,
    borderRadius: 5,
    backgroundColor: "#d9480f",
  },
  label: { marginTop: 3, fontSize: 12, lineHeight: 16, fontWeight: "500" },
  labelOn: { fontWeight: "700" },
});
