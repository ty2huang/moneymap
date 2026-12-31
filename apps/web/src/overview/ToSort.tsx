import { fetchHoldings, fetchRooms } from "@moneymap/client/data/reports";
import { BLANK, type Filters } from "@moneymap/client/lib/filters";
import type { IconName } from "@moneymap/client/look/icons";
import {
  type ToSort as Item,
  type Lacking,
  owedBack,
  toSort,
} from "@moneymap/client/overview/toSort";
import { makeRowBuilder } from "@moneymap/client/transactions/rows";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { useReport } from "../app/useReport";
import { Icon } from "../ui/Icon";
import { PATHS } from "./OverviewCard";

const LACKING: Record<Lacking, Filters> = {
  category: { category: { keys: [BLANK] } },
  subcategory: { lacksSubcategory: { keys: ["yes"] } },
};
const OWED_BACK: Filters = { reimbursable: { keys: ["owed"] } };

// Nothing shows if there isn't anything.
export function ToSort() {
  const { people } = useHousehold();
  const home = useHomeCurrency();
  const transaction = useHouseholdState((s) => s.records.transaction);
  const reimbursement = useHouseholdState((s) => s.records.reimbursement);
  const account = useHouseholdState((s) => s.records.account);
  const category = useHouseholdState((s) => s.records.category);
  const holdings = useReport(["holdings"], fetchHoldings);
  const rooms = useReport(["rooms"], fetchRooms);
  const [rowsOf] = useState(makeRowBuilder);
  const items = toSort({ transaction, account, category }, people, holdings, rooms);
  const owed = owedBack(rowsOf(transaction, reimbursement, account), home);
  if (!items.length && !owed) return null;
  return (
    <ul className="card to-sort" aria-label="To sort out">
      {items.map((item) => (
        <Line
          key={item.key}
          page={item.page}
          text={item.text}
          icon="alert"
          {...(item.page === "transactions" && { filters: LACKING[item.lacks] })}
        />
      ))}
      {owed && <Line page="transactions" text={owed.text} icon="rotate" filters={OWED_BACK} />}
    </ul>
  );
}

interface LineProps {
  page: Item["page"];
  text: string;
  icon: IconName;
  filters?: Filters;
}

function Line({ page, text, icon, filters }: LineProps) {
  const navigate = useNavigate();
  const to = PATHS[page];
  const content = (
    <>
      <Icon name={icon} size={16} className={`is-${icon}`} />
      <span>{text}</span>
      <Icon name="chevronRight" size={16} />
    </>
  );
  return (
    <li>
      {filters ? (
        // Not a link, because in a new tab it would lose the filters.
        <button type="button" onClick={() => void navigate({ to, state: { filters } })}>
          {content}
        </button>
      ) : (
        <Link to={to}>{content}</Link>
      )}
    </li>
  );
}
