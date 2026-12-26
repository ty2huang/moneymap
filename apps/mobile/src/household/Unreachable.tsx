import { timestampDate } from "@bufbuild/protobuf/wkt";
import { isServerOnline } from "@moneymap/client/cloud/serverStates";
import { ago } from "@moneymap/client/lib/dates";
import type { IconName } from "@moneymap/client/look/icons";
import type { HomeServer } from "@moneymap/contract/cloud";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg from "react-native-svg";
import { Button, ButtonRow } from "../ui/Button";
import { Rows } from "../ui/Card";
import { Contours } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { Trail } from "../ui/Trail";
import { Txt } from "../ui/Txt";
import { colors, GAP } from "../ui/theme";

interface Props {
  // Of the household.
  name: string;
  server: HomeServer | undefined;
  // Null for an owner.
  owners: string | null;
  // About edits that aren't saved yet. Empty if there are none.
  kept: string;
  onRetry: () => void;
  footer: ReactNode;
}

const HILLS = [
  { x: 270, y: 60, rings: 8, innermost: 14, gap: 22, seed: 0.4 },
  { x: 30, y: 190, rings: 6, innermost: 16, gap: 22, seed: 2.1 },
];

// In place of the household while its computer doesn't answer.
export function Unreachable({ name, server, owners, kept, onRetry, footer }: Props) {
  const { top, bottom } = useSafeAreaInsets();
  const computer = server?.label || "Its computer";
  const isOnline = Boolean(server && isServerOnline(server));
  const lastSeen = server?.lastSeenAt && ago(timestampDate(server.lastSeenAt));
  const checks = isOnline
    ? ["Try another network, such as mobile data", "Give it a few minutes if it was just turned on"]
    : [
        `${computer} is on and awake`,
        "It’s connected to the internet",
        "MoneyMap Server is running",
      ];
  const text = isOnline
    ? `${computer} is online, but this phone can’t connect to it.`
    : `${lastSeen ? `Last heard from it ${lastSeen}. ` : ""}Your records are safe on it.`;
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.page, { paddingTop: top + 12, paddingBottom: bottom + 20 }]}
    >
      <Txt look="title" style={styles.name} numberOfLines={1}>
        {name}
      </Txt>
      <WayThere isOnline={isOnline} />
      <View style={styles.texts}>
        <Txt
          look="title"
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={styles.title}
        >
          {isOnline ? "Can’t reach your home computer" : "Your home computer is offline"}
        </Txt>
        <Txt color={colors.text2}>{text}</Txt>
        {kept !== "" && <Txt color={colors.text2}>{kept}</Txt>}
      </View>
      <View style={styles.checks}>
        <Txt look="label" style={styles.check}>
          {isOnline ? "What can help:" : owners ? `Ask ${owners} to check that:` : "Check that:"}
        </Txt>
        <Rows inset={54}>
          {checks.map((check, i) => (
            <View key={check} style={styles.step} accessible>
              <View style={styles.number}>
                <Txt color={colors.deep} style={styles.digit} allowFontScaling={false}>
                  {i + 1}
                </Txt>
              </View>
              <Txt style={styles.stepText}>{check}</Txt>
            </View>
          ))}
        </Rows>
      </View>
      <ButtonRow>
        <Button label="Try again" icon="refresh" onPress={onRetry} />
      </ButtonRow>
      <View style={styles.footer}>{footer}</View>
    </ScrollView>
  );
}

// This phone, and the way to the computer that stops halfway.
const WayThere = ({ isOnline }: { isOnline: boolean }) => (
  <View
    style={styles.map}
    importantForAccessibility="no-hide-descendants"
    accessibilityElementsHidden
  >
    <Contours width={358} height={190} hills={HILLS} />
    <View style={styles.way}>
      <Svg width="100%" height="100%" viewBox="0 0 358 190">
        <Trail d="M66 134C110 130 130 112 158 106" width={4} />
        <Trail d="M206 88C232 80 250 74 270 62" width={4} color="rgba(255, 255, 255, 0.4)" />
      </Svg>
      <Pin icon="phone" style={styles.phone} color={colors.deep} />
      <Pin icon="computer" style={[styles.computer, isOnline && styles.online]} color="#ffffff" />
    </View>
  </View>
);

const Pin = ({ icon, style, color }: { icon: IconName; style: object; color: string }) => (
  <View style={[styles.pin, style]}>
    <Icon name={icon} size={24} color={color} />
  </View>
);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  page: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    paddingHorizontal: GAP,
    gap: 20,
  },
  name: { paddingHorizontal: 4 },
  map: {
    height: 190,
    alignItems: "center",
    overflow: "hidden",
    borderRadius: 24,
    borderCurve: "continuous",
    backgroundColor: colors.deep,
  },
  way: { width: 358, height: 190 },
  pin: {
    position: "absolute",
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    borderCurve: "continuous",
  },
  phone: { left: 32, top: 110, backgroundColor: colors.trail },
  computer: { left: 264, top: 34, backgroundColor: "#5a7b75" },
  online: { backgroundColor: colors.accent },
  texts: { gap: 6, paddingHorizontal: 4 },
  title: { fontSize: 24, lineHeight: 30 },
  checks: { gap: 8 },
  check: { paddingHorizontal: 4 },
  step: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  number: {
    width: 26,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: colors.accentSoft,
  },
  digit: { fontSize: 13.5, lineHeight: 18, fontWeight: "700" },
  stepText: { flex: 1, fontWeight: "500" },
  footer: { gap: 6 },
});
