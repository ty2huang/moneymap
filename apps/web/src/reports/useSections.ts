import { makeBook, sortInUse } from "@moneymap/client/categories/book";
import { fetchIncomeExpenses, type ReportMode } from "@moneymap/client/data/reports";
import { sectionsOf } from "@moneymap/client/reports/pivot";
import { useHousehold, useHouseholdState } from "../app/household";
import { useReport } from "../app/useReport";

// Income and expenses by category, and the categories that this person leaves out of them.
export function useSections(mode: ReportMode) {
  const { me } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const report = useReport(["incomeExpenses", mode], (c) => fetchIncomeExpenses(c, mode));
  // The last answer still shows while the server works out the other mode.
  const shownMode = report?.mode ?? mode;
  const book = makeBook(records.category, sortInUse(records, me.userId));
  const sections = sectionsOf(shownMode, report?.cells ?? [], { book, accounts: records.account });
  const hidden = records.memberSettings.get(me.userId)?.reportHiddenIds ?? [];
  return { report, sections, hidden, shownMode };
}
