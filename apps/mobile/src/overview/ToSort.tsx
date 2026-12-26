import { fetchHoldings, fetchRooms } from "@moneymap/client/data/reports";
import { sumTexts } from "@moneymap/client/lib/money";
import type { IconName } from "@moneymap/client/look/icons";
import { type ToSort as Item, toSort } from "@moneymap/client/overview/toSort";
import { useRouter } from "expo-router";
import {
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useReport,
  useTransactions,
} from "../household/household";
import { ALL } from "../lists/period";
import { NO_CATEGORY, wholeView } from "../transactions/view";
import { Rows, Tile } from "../ui/Card";
import { AMBER, GREEN } from "../ui/hues";
import { Chevron, Row } from "../ui/Row";

const ICONS: Record<Item["page"], IconName> = {
  transactions: "tag",
  holdings: "trending",
  contributionLimits: "gauge",
};

// What someone should look at. Nothing shows if there isn't anything.
export function ToSort() {
  const router = useRouter();
  const { people, views } = useHousehold();
  const transaction = useHouseholdState((s) => s.records.transaction);
  const account = useHouseholdState((s) => s.records.account);
  const home = useHomeCurrency();
  const { rows } = useTransactions();
  const items = toSort(
    { transaction, account },
    people,
    useReport(["holdings"], fetchHoldings),
    useReport(["rooms"], fetchRooms),
  );
  const owed = rows.filter((row) => row.owed);
  if (!items.length && !owed.length) return null;

  const open = (filter: Partial<typeof wholeView>) => {
    views.transactions.setState({ ...wholeView, period: ALL, ...filter });
    router.navigate({ pathname: "/activity", params: { page: "transactions" } });
  };
  const amounts = sumTexts(
    owed.map(({ owed: cents, currency }) => ({ cents, currency })),
    home,
  );
  return (
    <Rows>
      {items.map(({ page, text }) => (
        <Row
          key={text}
          image={<Tile icon={ICONS[page]} hue={AMBER} />}
          title={text}
          isLong
          after={<Chevron />}
          onPress={() =>
            page === "transactions"
              ? open({ categoryId: NO_CATEGORY })
              : router.navigate({ pathname: "/balances", params: { page } })
          }
        />
      ))}
      {owed.length > 0 && (
        <Row
          image={<Tile icon="rotate" hue={GREEN} />}
          title={`${amounts.join(" ")} owed back to you`}
          text={`From ${owed.length} expense${owed.length === 1 ? "" : "s"}`}
          after={<Chevron />}
          onPress={() => open({ reimbursed: "owed" })}
        />
      )}
    </Rows>
  );
}
