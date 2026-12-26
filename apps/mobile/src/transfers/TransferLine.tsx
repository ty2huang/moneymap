import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { ELSEWHERE, sentIn, type TransferRow } from "@moneymap/client/transfers/rows";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AccountBadge } from "../accounts/AccountBadge";
import { Row } from "../ui/Row";
import { colors } from "../ui/theme";

// What's beside its badges, for the lines between rows.
export const BESIDE_BADGES = 76;

interface BadgesProps extends Pick<TransferRow, "from" | "to"> {
  // 1 is for a row.
  scale?: number;
}

// Where it came from, with where it went over its corner.
export const Badges = ({ from, to, scale = 1 }: BadgesProps) => (
  <View style={{ width: 48 * scale, height: 44 * scale }}>
    <AccountBadge account={from} size={30 * scale} />
    <View style={[styles.to, { borderRadius: 11 * scale }]}>
      <AccountBadge account={to} size={28 * scale} />
    </View>
  </View>
);

export const sentText = (row: TransferRow, home: Currency) =>
  row.sent === null ? "No amount" : money(row.sent, sentIn(row, home));

export function TransferLine({ row, home }: { row: TransferRow; home: Currency }) {
  const router = useRouter();
  const arrived = fmtDate(row.receivedOn, { month: "short", day: "numeric" });
  return (
    <Row
      image={<Badges {...row} />}
      title={row.to?.name ?? ELSEWHERE}
      text={`From ${row.from?.name ?? ELSEWHERE}`}
      value={sentText(row, home)}
      {...(row.sent === null && { valueColor: colors.warning })}
      {...(row.receivedOn !== row.date && { note: `Arrived ${arrived}` })}
      onPress={() => router.navigate({ pathname: "/transfer/[id]", params: { id: row.id } })}
    />
  );
}

const styles = StyleSheet.create({
  to: {
    position: "absolute",
    right: 0,
    bottom: 0,
    borderWidth: 2,
    borderColor: colors.surface,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
});
