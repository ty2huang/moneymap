import { fetchNetWorth } from "@moneymap/client/data/reports";
import { startFor } from "@moneymap/client/data/startDate";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { totalsNow, wholeText } from "@moneymap/client/overview/summary";
import { lineOf, type Trend, trendOf } from "@moneymap/client/overview/trend";
import { useIsFocused, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Households, useHouseholdChoices } from "../household/Households";
import {
  useBalances,
  useHomeCurrency,
  useHousehold,
  useReport,
  useSettings,
  useToday,
} from "../household/household";
import { Avatar } from "../ui/Avatar";
import { Contours } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { LightStatusBar } from "../ui/LightStatusBar";
import { Place, Trail } from "../ui/Trail";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

const HILLS = [
  { x: 330, y: 70, rings: 9, innermost: 18, gap: 24, seed: 0.4 },
  { x: 20, y: 350, rings: 7, innermost: 24, gap: 26, seed: 2.1 },
];
const CHART_HEIGHT = 118;
// So that the mark for today isn't cut off.
const AFTER_TODAY = 34;

export function Hero() {
  const home = useHomeCurrency();
  const today = useToday();
  const startFrom = startFor(useSettings(), "netWorth");
  const netWorth = useReport(["netWorth"], fetchNetWorth);
  const { totals, leftOut } = totalsNow(useBalances(), netWorth);
  const trend = netWorth && totals && trendOf(netWorth, totals, startFrom, today);
  // Another tab, or a page over this one, has a light top.
  const isOnScreen = useIsFocused();
  return (
    <View style={styles.hero}>
      {isOnScreen && <LightStatusBar />}
      <Contours width={390} height={350} hills={HILLS} />
      <Household />
      <View style={styles.worth} accessible>
        <Txt color={colors.onDeep}>Net worth</Txt>
        <Txt
          isNumber
          color="#ffffff"
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1.2}
          style={styles.amount}
        >
          {wholeText(totals?.netWorth, home)}
        </Txt>
        {trend && <Change trend={trend} home={home} />}
        {leftOut.length > 0 && (
          <Txt look="small" color={colors.onDeep}>
            Accounts in {leftOut.join(" and ")} are left out, because there’s no exchange rate for
            today yet.
          </Txt>
        )}
      </View>
      {trend ? <Chart trend={trend} /> : <View style={styles.noChart} />}
    </View>
  );
}

function Household() {
  const router = useRouter();
  const { me, name } = useHousehold();
  const { hasOthers } = useHouseholdChoices();
  const [isChoosing, setIsChoosing] = useState(false);
  return (
    <View style={styles.household}>
      <Pressable
        accessibilityRole={hasOthers ? "button" : "header"}
        disabled={!hasOthers}
        style={styles.name}
        onPress={() => setIsChoosing(true)}
      >
        <Txt look="heading" color="#ffffff" numberOfLines={1} style={styles.nameText}>
          {name}
        </Txt>
        {hasOthers && <Icon name="chevronDown" size={18} color="#ffffff" />}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${me.name}, open Setup`}
        hitSlop={6}
        onPress={() => router.navigate("/setup")}
      >
        <Avatar person={me} size={38} isOnDeep />
      </Pressable>
      {isChoosing && <Households onClose={() => setIsChoosing(false)} />}
    </View>
  );
}

function Change({ trend: { change, since }, home }: { trend: Trend; home: Currency }) {
  const amount = change ? money(Math.abs(change), home, { whole: true }) : "No change";
  const direction = change ? (change < 0 ? "Down " : "Up ") : "";
  const day = fmtDate(since, { month: "short", day: "numeric", year: "numeric" });
  return (
    <View style={styles.change} accessibilityLabel={`${direction}${amount} since ${day}`}>
      {change !== 0 && (
        <Icon name={change < 0 ? "arrowDown" : "arrowUp"} size={17} color={colors.trail} />
      )}
      <Txt isNumber color={colors.trail} style={styles.changeText}>
        {amount} since {day}
      </Txt>
    </View>
  );
}

// The amounts above say the same, so screen readers skip it.
function Chart({ trend }: { trend: Trend }) {
  const { width } = useWindowDimensions();
  const points = lineOf(trend.points, { width: width - AFTER_TODAY, top: 14, bottom: 84 });
  const [x, y] = points.at(-1) ?? [0, 0];
  const line = points.map((point, i) => `${i ? "L" : "M"}${point.map((n) => n.toFixed(1))}`);
  const d = line.join("");
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={width} height={CHART_HEIGHT}>
        <Path
          d={`${d}L${width},${y.toFixed(1)}L${width},${CHART_HEIGHT}L0,${CHART_HEIGHT}Z`}
          fill="#ffffff"
          fillOpacity={0.07}
        />
        <Trail d={d} />
        <Place x={x} y={y} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { overflow: "hidden", backgroundColor: colors.deep },
  household: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 20,
    paddingRight: 16,
  },
  name: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  nameText: { flexShrink: 1, fontWeight: "600" },
  worth: { paddingHorizontal: 20, paddingTop: 18, gap: 4 },
  amount: { fontSize: 50, lineHeight: 56, fontWeight: "700", letterSpacing: -1.7 },
  change: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 },
  changeText: { flexShrink: 1, fontWeight: "600" },
  noChart: { height: 28 },
});
