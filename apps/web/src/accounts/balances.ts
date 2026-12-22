import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useHousehold, useHouseholdState } from "../app/household";
import { msUntilTomorrow, todayISO } from "../lib/dates";

// The home server's clock can be a little behind this device's.
const CLOCK_DIFFERENCE_MS = 10_000;

export function useBalances(): ReadonlyMap<string, number> | undefined {
  const { client, me } = useHousehold();
  const version = useHouseholdState((s) => s.reportsVersion);
  const isLive = useHouseholdState((s) => s.status === "live");
  const { data } = useQuery({
    queryKey: ["balances", me.userId, version, todayISO()],
    queryFn: () => client.getBalances(),
    enabled: isLive,
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    // Transactions dated ahead count from their day on.
    refetchInterval: () => msUntilTomorrow() + CLOCK_DIFFERENCE_MS,
    refetchIntervalInBackground: true,
    // The server is on the home network, which can work without the internet.
    networkMode: "always",
    // A lost connection raises the version once it's back, which asks again.
    retry: false,
  });
  return data;
}
