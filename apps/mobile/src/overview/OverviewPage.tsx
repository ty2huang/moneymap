import { fetchNetWorth } from "@moneymap/client/data/reports";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { flowsOfMonth } from "@moneymap/client/overview/month";
import { totalsNow, wholeText } from "@moneymap/client/overview/summary";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Connection } from "../household/Connection";
import {
  useBalances,
  useCanEdit,
  useHomeCurrency,
  useReport,
  useToday,
} from "../household/household";
import { LeftOut } from "../household/LeftOut";
import { useShownAs } from "../household/page";
import { useSections } from "../reports/useSections";
import { Bar } from "../ui/Bar";
import { TextLink } from "../ui/Button";
import { Card, Part } from "../ui/Card";
import { FAB_ROOM, Fab } from "../ui/Fab";
import { PAGE_END } from "../ui/Page";
import { Txt } from "../ui/Txt";
import { colors, GAP, PART_GAP } from "../ui/theme";
import { Breakdown } from "./Breakdown";
import { Hero } from "./Hero";
import { QuickAdd } from "./QuickAdd";
import { ToSort } from "./ToSort";

export function OverviewPage() {
  useShownAs("overview");
  const { top } = useSafeAreaInsets();
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  // Asked first, because if the server gets stuck on net worth, it answers nothing after it.
  const balances = useBalances();
  const netWorth = useReport(["netWorth"], fetchNetWorth);
  const { totals, leftOut } = totalsNow(netWorth, balances);
  const [isAdding, setIsAdding] = useState(false);
  return (
    <View style={styles.page}>
      {/* Stays there when the rest scrolls, so that the phone's own icons can be read. */}
      <View style={{ height: top, backgroundColor: colors.deep }} />
      <Connection />
      <ScrollView>
        <Hero worth={totals?.netWorth} netWorth={netWorth} leftOut={leftOut} />
        <View style={[styles.parts, { paddingBottom: canEdit ? FAB_ROOM : PAGE_END }]}>
          <ToSort />
          <ThisMonth leftOut={leftOut} />
          {totals && (
            <Part title="What you own and owe">
              <Breakdown totals={totals} home={home} />
            </Part>
          )}
        </View>
      </ScrollView>
      {canEdit && <Fab label="Add" onPress={() => setIsAdding(true)} />}
      {isAdding && <QuickAdd onClose={() => setIsAdding(false)} />}
    </View>
  );
}

// `leftOut` has the currencies that the top of the page already says are left out.
function ThisMonth({ leftOut }: { leftOut: readonly Currency[] }) {
  const router = useRouter();
  const today = useToday();
  const home = useHomeCurrency();
  const { report, sections, hidden } = useSections("net");
  if (!report) return null;
  const { cameIn, wentOut, net } = flowsOfMonth(sections, hidden, today.slice(0, 7));
  const most = Math.max(cameIn, wentOut);
  const stats = [
    { label: "Came in", text: wholeText(cameIn, home), color: colors.accent },
    { label: "Went out", text: wholeText(wentOut, home), color: colors.out },
    { label: "Net", text: money(net, home, { whole: true, signed: true }) },
  ];
  return (
    <Part
      title={fmtDate(today, { month: "long" })}
      aside={<TextLink label="Reports" onPress={() => router.navigate("/reports")} />}
    >
      <Card style={styles.month}>
        <View style={styles.stats}>
          {stats.map(({ label, text, color }) => (
            <View key={label} style={styles.stat} accessible>
              <View style={styles.statLabel}>
                {color && <View style={[styles.dot, { backgroundColor: color }]} />}
                <Txt look="small">{label}</Txt>
              </View>
              <Txt look="heading" isNumber numberOfLines={1} adjustsFontSizeToFit>
                {text}
              </Txt>
            </View>
          ))}
        </View>
        {most > 0 && (
          <View style={styles.bars}>
            <Bar share={cameIn / most} back="transparent" />
            <Bar share={wentOut / most} color={colors.out} back="transparent" />
          </View>
        )}
      </Card>
      <LeftOut
        currencies={report.leftOut.filter((currency) => !leftOut.includes(currency))}
        what="Some amounts of this or other months"
      />
    </Part>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  parts: { paddingHorizontal: GAP, paddingTop: GAP, gap: PART_GAP },
  month: { padding: 16, gap: 14 },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1 },
  statLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  bars: { gap: 6 },
});
