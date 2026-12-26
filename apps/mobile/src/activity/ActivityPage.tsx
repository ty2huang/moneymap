import type { Page } from "@moneymap/client/data/model";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useCanEdit, useTrades } from "../household/household";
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
  const { accounts } = useTrades();
  const open: Tab = TABS.find(({ key }) => key === page)?.key ?? "transactions";
  useShownAs(open);
  return (
    <View style={styles.page}>
      <PageHeader title="Activity" />
      <PageTabs tabs={TABS} open={open} onOpen={(key) => router.setParams({ page: key })} />
      {open === "transactions" && <TransactionList />}
      {open === "transfers" && <TransferList />}
      {open === "investments" && <TradeList />}
      {open === "transactions" && canEdit && (
        <Fab label="Add transaction" onPress={() => router.navigate("/transaction-form/new")} />
      )}
      {open === "transfers" && canEdit && (
        <Fab label="Add transfer" onPress={() => router.navigate("/transfer-form/new")} />
      )}
      {open === "investments" && canEdit && accounts.some((a) => !a.disabledOn) && (
        <Fab label="Add trade" onPress={() => router.navigate("/trade-form/new")} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.background } });
