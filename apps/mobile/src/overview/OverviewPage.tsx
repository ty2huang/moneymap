import {
  fetchActivity,
  fetchHoldings,
  fetchNetWorth,
  fetchRooms,
} from "@moneymap/client/data/reports";
import { owedOf, ownedOf } from "@moneymap/client/data/totals";
import { ago } from "@moneymap/client/lib/dates";
import { activityText } from "@moneymap/client/overview/activity";
import { countsOf, greeting, totalsNow, wholeText } from "@moneymap/client/overview/summary";
import { toSort } from "@moneymap/client/overview/toSort";
import { useRouter } from "expo-router";
import { Fragment } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  useBalances,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useReport,
} from "../household/household";
import { NO_CATEGORY, wholeView } from "../transactions/view";
import { Avatar } from "../ui/Avatar";
import { Card, CardHeader, Divider } from "../ui/Card";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { Txt } from "../ui/Txt";
import { card, colors } from "../ui/theme";
import { Breakdown } from "./Breakdown";

const RECENT = 6;

export function OverviewPage() {
  const { me, name } = useHousehold();
  const account = useHouseholdState((s) => s.records.account);
  const asset = useHouseholdState((s) => s.records.asset);
  const home = useHomeCurrency();
  const { totals, leftOut } = totalsNow(useBalances(), useReport(["netWorth"], fetchNetWorth));
  const counts = countsOf({ account, asset });
  const whole = (cents: number | undefined) => wholeText(cents, home);
  return (
    <Page
      title={`${greeting()}, ${me.name.split(" ")[0]}`}
      text={`Here’s where ${name} stands today.`}
    >
      <View style={styles.stats}>
        <Stat label="Net worth" value={whole(totals?.netWorth)} note="Own minus owe" isPrimary />
        <Stat label="Cash available" value={whole(totals?.cash)} note="Chequing, savings & cash" />
      </View>
      <View style={styles.stats}>
        <Stat label="Assets" value={whole(totals && ownedOf(totals))} note={counts.owned} />
        <Stat label="Liabilities" value={whole(totals && owedOf(totals))} note={counts.owed} />
      </View>
      {leftOut.length > 0 && (
        <Txt look="small">
          Accounts in {leftOut.join(" and ")} are left out, because there’s no exchange rate for
          today yet.
        </Txt>
      )}
      <ToSort />
      {totals && (
        <Card>
          <CardHeader title="Net worth breakdown" />
          <Breakdown totals={totals} home={home} />
        </Card>
      )}
      <Activity />
    </Page>
  );
}

interface StatProps {
  label: string;
  value: string;
  note: string;
  isPrimary?: boolean;
}

const Stat = ({ label, value, note, isPrimary = false }: StatProps) => (
  <View style={[card, styles.stat, isPrimary && styles.primary]} accessible>
    <Txt look="label">{label}</Txt>
    <Txt
      isNumber
      style={styles.value}
      color={isPrimary ? colors.accentPressed : colors.text}
      numberOfLines={1}
      adjustsFontSizeToFit
    >
      {value}
    </Txt>
    <Txt look="small">{note}</Txt>
  </View>
);

// What someone should look at. Nothing shows if there isn't anything.
function ToSort() {
  const router = useRouter();
  const { people, view } = useHousehold();
  const transaction = useHouseholdState((s) => s.records.transaction);
  const account = useHouseholdState((s) => s.records.account);
  const holdings = useReport(["holdings"], fetchHoldings);
  const rooms = useReport(["rooms"], fetchRooms);
  const items = toSort({ transaction, account }, people, holdings, rooms);
  if (!items.length) return null;
  return (
    <Card>
      {items.map(({ page, text }, i) => {
        // The others are on pages that this app doesn't have yet.
        const canOpen = page === "transactions";
        return (
          <Fragment key={text}>
            {i > 0 && <Divider />}
            <Pressable
              accessibilityRole={canOpen ? "button" : "text"}
              disabled={!canOpen}
              style={({ pressed }) => [styles.toSort, pressed && styles.pressed]}
              onPress={() => {
                view.setState({ ...wholeView, categoryId: NO_CATEGORY, period: "all" });
                router.navigate("/transactions");
              }}
            >
              <Icon name="alert" color={colors.warning} />
              <Txt look="label" color={colors.text} style={styles.grow}>
                {text}
              </Txt>
              {canOpen && <Icon name="chevronRight" size={18} color={colors.text3} />}
            </Pressable>
          </Fragment>
        );
      })}
    </Card>
  );
}

function Activity() {
  const { people } = useHousehold();
  const items = useReport(["activity", RECENT], (client) => fetchActivity(client, RECENT));
  return (
    <Card>
      <CardHeader title="Recent activity" />
      {items?.length === 0 && (
        <Txt look="label" style={styles.nothing}>
          Nothing yet.
        </Txt>
      )}
      {items?.map((item, i) => {
        const person = people.find(({ userId }) => userId === item.userId);
        return (
          // Two can be the same in every way, and this list has no state that belongs to one of them.
          <Fragment key={i}>
            {i > 0 && <Divider />}
            <View style={styles.activity} accessible>
              <Avatar person={person} size={30} />
              <Txt look="label" style={styles.grow}>
                <Txt look="label" color={colors.text} style={styles.name}>
                  {person?.name ?? "Someone"}
                </Txt>{" "}
                {activityText(item)}
              </Txt>
              <Txt look="small">{ago(item.at)}</Txt>
            </View>
          </Fragment>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: "row", gap: 12, marginBottom: -4 },
  stat: { flex: 1, padding: 14, gap: 2 },
  primary: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  value: { fontSize: 21, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  toSort: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.surface2 },
  grow: { flex: 1 },
  nothing: { paddingHorizontal: 18, paddingBottom: 16 },
  activity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  name: { fontWeight: "600" },
});
