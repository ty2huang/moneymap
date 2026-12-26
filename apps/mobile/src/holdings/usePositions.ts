import { fetchHoldings } from "@moneymap/client/data/reports";
import { type Position, positionsIn } from "@moneymap/client/holdings/positions";
import { useMemo } from "react";
import { useHouseholdState, useReport } from "../household/household";

// Undefined until the server has worked them out.
export function usePositions(): Position[] | undefined {
  const account = useHouseholdState((s) => s.records.account);
  const trade = useHouseholdState((s) => s.records.trade);
  const holdings = useReport(["holdings"], fetchHoldings);
  return useMemo(
    () => holdings && positionsIn(holdings, { account, trade }),
    [holdings, account, trade],
  );
}
