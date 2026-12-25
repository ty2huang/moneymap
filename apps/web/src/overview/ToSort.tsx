import type { Page } from "@moneymap/client/data/model";
import { fetchHoldings, fetchRooms } from "@moneymap/client/data/reports";
import { toSort } from "@moneymap/client/overview/toSort";
import { Link } from "@tanstack/react-router";
import { useHousehold, useHouseholdState } from "../app/household";
import { useReport } from "../app/useReport";
import { Icon } from "../ui/Icon";

const PATHS = {
  contributionLimits: "/contribution-limits",
  holdings: "/holdings",
  transactions: "/transactions",
} as const satisfies Partial<Record<Page, string>>;

// Nothing shows if there isn't anything.
export function ToSort() {
  const { people } = useHousehold();
  const transaction = useHouseholdState((s) => s.records.transaction);
  const account = useHouseholdState((s) => s.records.account);
  const holdings = useReport(["holdings"], fetchHoldings);
  const rooms = useReport(["rooms"], fetchRooms);
  const items = toSort({ transaction, account }, people, holdings, rooms);
  if (!items.length) return null;
  return (
    <ul className="card to-sort" aria-label="To sort out">
      {items.map(({ page, text }) => (
        <li key={text}>
          <Link to={PATHS[page]}>
            <Icon name="alert" size={16} />
            <span>{text}</span>
            <Icon name="chevronRight" size={16} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
