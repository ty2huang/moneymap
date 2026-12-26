import { makeBook, sortInUse } from "@moneymap/client/categories/book";
import { fetchIncomeExpenses, type ReportMode } from "@moneymap/client/data/reports";
import { sectionsOf } from "@moneymap/client/reports/pivot";
import { useMemo } from "react";
import { useHousehold, useHouseholdState, useReport } from "../household/household";

// Income and expenses by category, and the categories that this person leaves out of them.
export function useSections(mode: ReportMode) {
  const { me } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const report = useReport(["incomeExpenses", mode], (c) => fetchIncomeExpenses(c, mode));
  const cells = report?.cells;
  const { category, account, memberSettings } = records;
  const book = useMemo(
    () => makeBook(category, sortInUse(records, me.userId)),
    [category, records, me.userId],
  );
  // The last answer still shows while the server works out the other mode.
  const shownMode = report?.mode ?? mode;
  const sections = useMemo(
    () => sectionsOf(shownMode, cells ?? [], { book, accounts: account }),
    [shownMode, cells, book, account],
  );
  const hidden = memberSettings.get(me.userId)?.reportHiddenIds ?? [];
  return { report, sections, hidden, shownMode };
}
