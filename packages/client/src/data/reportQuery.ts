import { msUntilTomorrow, todayISO } from "../lib/dates";
import type { HouseholdClient, HouseholdState } from "./client";

// The home server's clock can be a little behind this device's.
const CLOCK_DIFFERENCE_MS = 10_000;

// Options for TanStack Query that keep what a server worked out up to date. The key has to name the report and
// everything that fetchReport asks it with.
export const reportQuery = <T>(
  client: HouseholdClient,
  { reportsVersion, status }: Pick<HouseholdState, "reportsVersion" | "status">,
  key: readonly (string | number)[],
  fetchReport: (client: HouseholdClient) => Promise<T>,
) => ({
  queryKey: [...key, client.id, reportsVersion, todayISO()],
  queryFn: () => fetchReport(client),
  enabled: status === "live",
  staleTime: Number.POSITIVE_INFINITY,
  // Records dated ahead count from their day on.
  refetchInterval: () => msUntilTomorrow() + CLOCK_DIFFERENCE_MS,
  refetchIntervalInBackground: true,
  // The server is on the home network, which can work without the internet.
  networkMode: "always" as const,
  // A lost connection raises the version once it's back, which asks again.
  retry: false,
});
