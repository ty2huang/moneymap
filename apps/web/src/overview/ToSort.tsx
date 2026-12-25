import { PLANS } from "@moneymap/client/data/plans";
import { fetchHoldings, fetchRooms } from "@moneymap/client/data/reports";
import { Link, type LinkProps } from "@tanstack/react-router";
import { useHousehold, useHouseholdState } from "../app/household";
import { useReport } from "../app/useReport";
import { Icon } from "../ui/Icon";

// What someone should look at. Nothing shows if there isn't anything.
export function ToSort() {
  const { people } = useHousehold();
  const transactions = useHouseholdState((s) => s.records.transaction);
  const accounts = useHouseholdState((s) => s.records.account);
  const holdings = useReport(["holdings"], fetchHoldings)?.filter(
    (h) => !accounts.get(h.accountId)?.disabledOn,
  );
  const rooms = useReport(["rooms"], fetchRooms);
  const uncategorized = [...transactions.values()].filter((t) => !t.categoryId).length;
  const missing = new Set(holdings?.filter((h) => h.isMissingTrades).map((h) => h.symbol));
  const unpriced = new Set(holdings?.filter((h) => h.price === null).map((h) => h.symbol));
  const over = (rooms?.people ?? []).filter((r) => r.now && r.now.left < 0);
  const nameOf = (userId: string) =>
    people.find((p) => p.userId === userId)?.name.split(" ")[0] ?? "Someone";

  const items: { to: LinkProps["to"]; text: string }[] = [
    ...over.map(({ plan, userId }) => ({
      to: "/contribution-limits" as const,
      text: `${nameOf(userId)} is over the ${PLANS[plan].label} limit`,
    })),
    ...(missing.size
      ? [
          {
            to: "/holdings" as const,
            text: `More ${[...missing].join(", ")} sold than bought. A purchase is missing.`,
          },
        ]
      : []),
    ...(unpriced.size
      ? [{ to: "/holdings" as const, text: `No price yet for ${[...unpriced].join(", ")}` }]
      : []),
    ...(uncategorized
      ? [
          {
            to: "/transactions" as const,
            text: `${uncategorized} transaction${uncategorized === 1 ? "" : "s"} without a category`,
          },
        ]
      : []),
  ];
  if (!items.length) return null;
  return (
    <ul className="card to-sort" aria-label="To sort out">
      {items.map(({ to, text }) => (
        <li key={text}>
          <Link to={to}>
            <Icon name="alert" size={16} />
            <span>{text}</span>
            <Icon name="chevronRight" size={16} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
