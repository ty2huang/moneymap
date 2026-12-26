import type { Page } from "@moneymap/client/data/model";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useShownAs } from "../household/page";
import { PageHeader, PageTabs } from "../ui/Page";
import { colors } from "../ui/theme";
import { IncomeExpenses } from "./IncomeExpenses";
import { NetWorth } from "./NetWorth";

const TABS = [
  { key: "incomeExpenses", label: "Income & expenses" },
  { key: "netWorth", label: "Net worth" },
] as const satisfies { key: Page; label: string }[];
type Tab = (typeof TABS)[number]["key"];

export function ReportsPage() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  const router = useRouter();
  const open: Tab = page === "netWorth" ? page : "incomeExpenses";
  useShownAs(open);
  return (
    <View style={styles.page}>
      <PageHeader title="Reports" />
      <PageTabs tabs={TABS} open={open} onOpen={(key) => router.setParams({ page: key })} />
      {open === "netWorth" ? <NetWorth /> : <IncomeExpenses />}
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.background } });
