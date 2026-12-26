import type { Page } from "@moneymap/client/data/model";
import { isInvesting } from "@moneymap/client/investments/stocks";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useCanEdit, useHouseholdState } from "../household/household";
import { useShownAs } from "../household/page";
import { TradeList } from "../investments/TradeList";
import { TransactionList } from "../transactions/TransactionList";
import { TransferList } from "../transfers/TransferList";
import { Fab } from "../ui/Fab";
import { PageHeader, PageTabs } from "../ui/Page";
import { colors } from "../ui/theme";

const TABS = [
  { key: "transactions", label: "Transactions" },
  { key: "transfers", label: "Transfers" },
  { key: "investments", label: "Investments" },
] as const satisfies { key: Page; label: string }[];
type Tab = (typeof TABS)[number]["key"];

export function ActivityPage() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  const router = useRouter();
  const canEdit = useCanEdit();
  const records = useHouseholdState((s) => s.records.account);
  const active = [...records.values()].filter((a) => !a.disabledOn);
  const open: Tab = TABS.find(({ key }) => key === page)?.key ?? "transactions";
  useShownAs(open);
  return (
    <View style={styles.page}>
      <PageHeader title="Activity" />
      <PageTabs tabs={TABS} open={open} onOpen={(key) => router.setParams({ page: key })} />
      {open === "transactions" && <TransactionList />}
      {open === "transfers" && <TransferList />}
      {open === "investments" && <TradeList />}
      {open === "transactions" && canEdit && active.length > 0 && (
        <Fab label="Add transaction" onPress={() => router.navigate("/transaction-form/new")} />
      )}
      {open === "transfers" && canEdit && active.length > 0 && (
        <Fab label="Add transfer" onPress={() => router.navigate("/transfer-form/new")} />
      )}
      {open === "investments" && canEdit && active.some(isInvesting) && (
        <Fab label="Add trade" onPress={() => router.navigate("/trade-form/new")} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.background } });
