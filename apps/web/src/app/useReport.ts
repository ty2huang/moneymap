import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { HouseholdClient } from "../data/client";
import { fetchBalances } from "../data/reports";
import { msUntilTomorrow, todayISO } from "../lib/dates";
import { useHousehold, useHouseholdState } from "./household";

// The home server's clock can be a little behind this device's.
const CLOCK_DIFFERENCE_MS = 10_000;

// Undefined until the server first answers. After that it stays up to date by itself. The key has
// to name the report and everything that fetchReport asks it with.
export function useReport<T>(
  key: readonly (string | number)[],
  fetchReport: (client: HouseholdClient) => Promise<T>,
): T | undefined {
  const { client } = useHousehold();
  const version = useHouseholdState((s) => s.reportsVersion);
  const isLive = useHouseholdState((s) => s.status === "live");
  const { data } = useQuery({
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
  return data;
}

export const useBalances = () => useReport(["balances"], fetchBalances);
