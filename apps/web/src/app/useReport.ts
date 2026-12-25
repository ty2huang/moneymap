import type { HouseholdClient } from "@moneymap/client/data/client";
import { fetchBalances } from "@moneymap/client/data/reports";
import { msUntilTomorrow, todayISO } from "@moneymap/client/lib/dates";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useHousehold, useHouseholdState } from "./household";

// The home server's clock can be a little behind this device's.
const CLOCK_DIFFERENCE_MS = 10_000;

// Undefined until the server first answers. After that it stays up to date by itself. The key has
// to name the report and everything that fetchReport asks it with.
export const useReport = <T>(...report: Parameters<typeof useAnswer<T>>): T | undefined =>
  useAnswer(...report).data;

// For when it matters that the server can't answer.
export function useAnswer<T>(
  key: readonly (string | number)[],
  fetchReport: (client: HouseholdClient) => Promise<T>,
): { data: T | undefined; isError: boolean } {
  const { client } = useHousehold();
  const version = useHouseholdState((s) => s.reportsVersion);
  const isLive = useHouseholdState((s) => s.status === "live");
  const { data, isError } = useQuery({
    queryKey: [...key, client.id, version, todayISO()],
    queryFn: () => fetchReport(client),
    enabled: isLive,
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    // Records dated ahead count from their day on.
    refetchInterval: () => msUntilTomorrow() + CLOCK_DIFFERENCE_MS,
    refetchIntervalInBackground: true,
    // The server is on the home network, which can work without the internet.
    networkMode: "always",
    // A lost connection raises the version once it's back, which asks again.
    retry: false,
  });
  return { data, isError };
}

export const useBalances = () => useReport(["balances"], fetchBalances);
