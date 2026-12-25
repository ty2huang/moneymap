import type { DatedPage } from "@moneymap/client/data/model";
import { startFor } from "@moneymap/client/data/startDate";
import { type Months, startMonths } from "@moneymap/client/lib/months";
import { useSettings } from "../app/household";
import { useKeptState } from "../app/useKeptState";
import type { TimelineProps, TimeUnit } from "../sheet/Timeline";

// The months chosen on a report, which are the household's own until someone chooses.
export function useTimeline(page: DatedPage, dates: readonly string[]): TimelineProps {
  const settings = useSettings();
  const [picked, onChoose] = useKeptState<Months | null | undefined>(`${page}.months`, undefined);
  const [unit, onUnit] = useKeptState<TimeUnit>(`${page}.unit`, "months");
  const preset = startMonths(startFor(settings, page), dates);
  return { dates, chosen: picked === undefined ? preset : picked, onChoose, unit, onUnit, preset };
}
