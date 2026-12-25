import type { HouseholdClient } from "@moneymap/client/data/client";
import { reportQuery } from "@moneymap/client/data/reportQuery";
import { fetchBalances } from "@moneymap/client/data/reports";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useHousehold, useHouseholdState } from "./household";

// Undefined until the server first answers. After that it stays up to date by itself.
export const useReport = <T>(...report: Parameters<typeof useAnswer<T>>): T | undefined =>
  useAnswer(...report).data;

// For when it matters that the server can't answer.
export function useAnswer<T>(
  key: readonly (string | number)[],
  fetchReport: (client: HouseholdClient) => Promise<T>,
): { data: T | undefined; isError: boolean } {
  const { client } = useHousehold();
  const reportsVersion = useHouseholdState((s) => s.reportsVersion);
  const status = useHouseholdState((s) => s.status);
  const { data, isError } = useQuery({
    ...reportQuery(client, { reportsVersion, status }, key, fetchReport),
    placeholderData: keepPreviousData,
  });
  return { data, isError };
}

export const useBalances = () => useReport(["balances"], fetchBalances);
