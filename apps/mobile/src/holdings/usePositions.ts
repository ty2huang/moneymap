import { fetchHoldings } from "@moneymap/client/data/reports";
import { type Position, positionsIn } from "@moneymap/client/holdings/positions";
import { useMemo } from "react";
import { useAnswer, useHouseholdState } from "../household/household";

interface Positions {
  // Undefined until the server has worked them out.
  positions: Position[] | undefined;
  isError: boolean;
}

export function usePositionsAnswer(): Positions {
  const account = useHouseholdState((s) => s.records.account);
  const trade = useHouseholdState((s) => s.records.trade);
  const { data: holdings, isError } = useAnswer(["holdings"], fetchHoldings);
  const positions = useMemo(
    () => holdings && positionsIn(holdings, { account, trade }),
    [holdings, account, trade],
  );
  return { positions, isError };
}

export const usePositions = () => usePositionsAnswer().positions;
