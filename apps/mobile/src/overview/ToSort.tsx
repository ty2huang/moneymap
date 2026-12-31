import { fetchHoldings, fetchRooms } from "@moneymap/client/data/reports";
import type { IconName } from "@moneymap/client/look/icons";
import {
  type ToSort as Item,
  type Lacking,
  owedBack,
  toSort,
} from "@moneymap/client/overview/toSort";
import { useRouter } from "expo-router";
import {
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useReport,
  useTransactions,
} from "../household/household";
import { ALL } from "../lists/period";
import { NO_CATEGORY, NO_SUBCATEGORY, wholeView } from "../transactions/view";
import { Rows, Tile } from "../ui/Card";
import { AMBER, GREEN } from "../ui/hues";
import { Chevron, Row } from "../ui/Row";

const ICONS: Record<Item["page"], IconName> = {
  transactions: "tag",
  holdings: "trending",
  contributionLimits: "gauge",
  accounts: "wallet",
};
const LACKING: Record<Lacking, string> = { category: NO_CATEGORY, subcategory: NO_SUBCATEGORY };

// What someone should look at. Nothing shows if there isn't anything.
export function ToSort() {
  const router = useRouter();
  const { people, views } = useHousehold();
  const transaction = useHouseholdState((s) => s.records.transaction);
  const account = useHouseholdState((s) => s.records.account);
  const category = useHouseholdState((s) => s.records.category);
  const home = useHomeCurrency();
  const { rows } = useTransactions();
  const items = toSort(
    { transaction, account, category },
    people,
    useReport(["holdings"], fetchHoldings),
    useReport(["rooms"], fetchRooms),
  );
  const owed = owedBack(rows, home);
  if (!items.length && !owed) return null;

  const open = (filter: Partial<typeof wholeView>) => {
    views.transactions.setState({ ...wholeView, period: ALL, ...filter });
    router.navigate({ pathname: "/activity", params: { page: "transactions" } });
  };
  return (
    <Rows>
      {items.map((item) => (
        <Row
          key={item.key}
          image={<Tile icon={ICONS[item.page]} hue={AMBER} />}
          title={item.text}
          isLong
          after={<Chevron />}
          onPress={() =>
            item.page === "transactions"
              ? open({ categoryId: LACKING[item.lacks] })
              : router.navigate({ pathname: "/balances", params: { page: item.page } })
          }
        />
      ))}
      {owed && (
        <Row
          image={<Tile icon="rotate" hue={GREEN} />}
          title={owed.text}
          text={`From ${owed.expenses} expense${owed.expenses === 1 ? "" : "s"}`}
          after={<Chevron />}
          onPress={() => open({ reimbursed: "owed" })}
        />
      )}
    </Rows>
  );
}
