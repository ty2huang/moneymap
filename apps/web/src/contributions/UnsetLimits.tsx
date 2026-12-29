import { canEditRecords } from "@moneymap/client/data/client";
import { fetchRooms } from "@moneymap/client/data/reports";
import { useHouseholdState } from "../app/household";
import { useReport } from "../app/useReport";

// Only for people who can set them.
export function UnsetLimits() {
  const canEdit = useHouseholdState(canEditRecords);
  const rooms = useReport(["rooms"], fetchRooms);
  const count = rooms?.people.filter(({ now }) => !now).length;
  if (!canEdit || !count) return null;
  return (
    <span className="count-pill nav-count">
      {count}
      <span className="sr-only"> not set</span>
    </span>
  );
}
