import { PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import type { UseQueryResult } from "@tanstack/react-query";
import { Outside } from "../app/OpenHousehold";

// A paused one waits for the browser to be online.
export const isLate = ({ failureCount, fetchStatus }: UseQueryResult) =>
  failureCount >= PATIENT_RETRIES || fetchStatus === "paused";

export const Opening = ({ isLate }: { isLate: boolean }) => (
  <Outside>
    <h2 role="status">{isLate ? "Can’t reach MoneyMap" : "Opening MoneyMap…"}</h2>
    {isLate && <p>Check your internet connection. This page opens as soon as it’s back.</p>}
  </Outside>
);
