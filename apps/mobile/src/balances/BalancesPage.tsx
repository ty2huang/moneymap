import type { Page } from "@moneymap/client/data/model";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AccountList } from "../accounts/AccountList";
import { AssetList } from "../assets/AssetList";
import { RoomList } from "../contributions/RoomList";
import { HoldingList } from "../holdings/HoldingList";
import { useShownAs } from "../household/page";
import { PageHeader, PageTabs } from "../ui/Page";
import { colors } from "../ui/theme";

const TABS = [
  { key: "accounts", label: "Accounts" },
  { key: "holdings", label: "Holdings" },
  { key: "assets", label: "Assets" },
  { key: "contributionLimits", label: "Limits" },
] as const satisfies { key: Page; label: string }[];
type Tab = (typeof TABS)[number]["key"];

const LISTS = {
  accounts: AccountList,
  holdings: HoldingList,
  assets: AssetList,
  contributionLimits: RoomList,
} satisfies Record<Tab, () => React.ReactNode>;

export function BalancesPage() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  const router = useRouter();
  const open: Tab = TABS.find(({ key }) => key === page)?.key ?? "accounts";
  useShownAs(open);
  const List = LISTS[open];
  return (
    <View style={styles.page}>
      <PageHeader title="Balances" />
      <PageTabs tabs={TABS} open={open} onOpen={(key) => router.setParams({ page: key })} />
      <List />
    </View>
  );
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: colors.background } });
