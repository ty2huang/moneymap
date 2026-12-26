import { fetchActivity, fetchNetWorth } from "@moneymap/client/data/reports";
import { ago, fmtDate } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import { activityText } from "@moneymap/client/overview/activity";
import { totalsNow, wholeText } from "@moneymap/client/overview/summary";
import { makePivot } from "@moneymap/client/reports/pivot";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Connection } from "../household/Connection";
import {
  useBalances,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useReport,
  useToday,
} from "../household/household";
import { LeftOut } from "../household/LeftOut";
import { useShownAs } from "../household/page";
import { useSections } from "../reports/useSections";
import { flowsIn } from "../reports/view";
import { Avatar } from "../ui/Avatar";
import { Bar } from "../ui/Bar";
import { TextLink } from "../ui/Button";
import { Card, Part, Rows } from "../ui/Card";
import { FAB_ROOM, Fab } from "../ui/Fab";
import { PAGE_END } from "../ui/Page";
import { Txt } from "../ui/Txt";
import { colors, GAP, PART_GAP } from "../ui/theme";
import { Breakdown } from "./Breakdown";
import { Hero } from "./Hero";
import { QuickAdd } from "./QuickAdd";
import { ToSort } from "./ToSort";

const RECENT = 6;

export function OverviewPage() {
  useShownAs("overview");
  const router = useRouter();
  const { top } = useSafeAreaInsets();
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  const { totals } = totalsNow(useBalances(), useReport(["netWorth"], fetchNetWorth));
  const [isAdding, setIsAdding] = useState(false);
  return (
    <View style={styles.page}>
      {/* Stays there when the rest scrolls, so that the phone's own icons can be read. */}
      <View style={{ height: top, backgroundColor: colors.deep }} />
      <Connection />
      <ScrollView>
        <Hero />
        <View style={[styles.parts, { paddingBottom: canEdit ? FAB_ROOM : PAGE_END }]}>
          <ToSort />
          <ThisMonth />
          {totals && (
            <Part
              title="What you own and owe"
              aside={<TextLink label="Balances" onPress={() => router.navigate("/balances")} />}
            >
              <Breakdown totals={totals} home={home} />
            </Part>
          )}
          <Activity />
        </View>
      </ScrollView>
      {canEdit && <Fab label="Add" onPress={() => setIsAdding(true)} />}
      {isAdding && <QuickAdd onClose={() => setIsAdding(false)} />}
    </View>
  );
}

function ThisMonth() {
  const router = useRouter();
  const today = useToday();
  const home = useHomeCurrency();
  const { report, sections, hidden } = useSections("net");
  if (!report) return null;
  const month = today.slice(0, 7);
  const months = [month];
  const pivot = makePivot(sections, { months, hiddenIds: new Set(hidden) }, "");
  const { cameIn, wentOut } = flowsIn(pivot, { id: month, label: "", months });
  const most = Math.max(cameIn, wentOut);
  const net = cameIn - wentOut;
  const stats = [
    { label: "Came in", text: wholeText(cameIn, home), color: colors.accent },
    { label: "Went out", text: wholeText(wentOut, home), color: colors.out },
    { label: "Net", text: money(net, home, { whole: true, signed: true }) },
  ];
  return (
    <Part
      title={`${fmtDate(today, { month: "long" })} so far`}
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
      <LeftOut currencies={report.leftOut} what="Some amounts" />
    </Part>
  );
}

function Activity() {
  const { people } = useHousehold();
  const items = useReport(["activity", RECENT], (client) => fetchActivity(client, RECENT));
  if (!items) return null;
  return (
    <Part title="Recent activity">
      {items.length ? (
        <Rows inset={62}>
          {items.map((item, i) => {
            const person = people.find(({ userId }) => userId === item.userId);
            return (
              // Two can be the same in every way, and this list has no state that belongs to one of them.
              <View key={i} style={styles.activity} accessible>
                <Avatar person={person} size={34} />
                <Txt look="label" style={styles.what}>
                  <Txt style={styles.who}>{person?.name ?? "Someone"}</Txt> {activityText(item)}
                </Txt>
                <Txt look="small">{ago(item.at)}</Txt>
              </View>
            );
          })}
        </Rows>
      ) : (
        <Card isPadded>
          <Txt look="label">Nothing yet.</Txt>
        </Card>
      )}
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
  activity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  what: { flex: 1 },
  who: { fontWeight: "600" },
});
