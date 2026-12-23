import type { ReactNode } from "react";
import { saveEdits, useHousehold, useHouseholdState, useSettings } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { hasCustomOrder, sortInUse } from "../categories/book";
import type { CategorySort, DatedPage, HouseholdSettings } from "../data/model";
import { dateParts, todayISO } from "../lib/dates";
import { rangeText } from "../reports/range";
import { toast } from "../ui/toast";

const PAGES: { page: DatedPage; label: string }[] = [
  { page: "transactions", label: "Transactions" },
  { page: "transfers", label: "Transfers" },
  { page: "investments", label: "Investments" },
  { page: "incomeExpenses", label: "Income & expenses" },
  { page: "netWorth", label: "Net worth" },
];
const SORTS: { value: CategorySort; label: string }[] = [
  { value: "custom", label: "Your household’s own order" },
  { value: "default", label: "The order they came in" },
  { value: "name", label: "A to Z" },
];
const PAST_YEARS = 10;

export function PreferencesPage() {
  const { client, me } = useHousehold();
  const settings = useSettings();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  if (!settings) return null;
  const { startFrom, startSkips, timeZone, currency } = settings;

  async function save(patch: Partial<HouseholdSettings>) {
    const edit = { op: "update", kind: "householdSettings", id: "household", patch } as const;
    if (await saveEdits(client, [edit])) toast("Saved for everyone");
  }
  async function saveSort(categorySort: CategorySort) {
    const edit = {
      op: "update",
      kind: "memberSettings",
      id: me.userId,
      patch: { categorySort },
    } as const;
    if (await saveEdits(client, [edit])) toast("Saved");
  }

  const [thisYear] = dateParts(todayISO());
  const years = Array.from({ length: PAST_YEARS }, (_, i) => String(thisYear - i));
  const starts = ["last-12", "this-year", ...years];
  const zones = Intl.supportedValuesOf("timeZone");
  const isLocked = !canEdit;
  return (
    <>
      <PageHeader
        title="Preferences"
        subtitle="How MoneyMap works for your household, and for you."
        canEdit={canEdit}
      >
        {null}
      </PageHeader>
      <section className="card prefs" aria-labelledby="for-everyone">
        <h2 id="for-everyone">For everyone</h2>
        <Setting
          id="start"
          label="Pages start with"
          hint="Anyone can still look further back. It’s only where a page opens."
        >
          <select
            id="start"
            className="select"
            disabled={isLocked}
            value={startFrom ?? "all"}
            onChange={(e) =>
              void save({ startFrom: e.target.value === "all" ? null : e.target.value })
            }
          >
            {[
              "all",
              ...starts,
              ...(startFrom && !starts.includes(startFrom) ? [startFrom] : []),
            ].map((start) => (
              <option key={start} value={start}>
                {rangeText(start)}
              </option>
            ))}
          </select>
        </Setting>
        {startFrom && (
          <fieldset className="plain-fieldset pref">
            <legend>On these pages</legend>
            <div>
              {PAGES.map(({ page, label }) => (
                <label key={page} className="check">
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={!startSkips.includes(page)}
                    onChange={(e) =>
                      void save({
                        startSkips: e.target.checked
                          ? startSkips.filter((x) => x !== page)
                          : [...startSkips, page],
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <Setting
          id="zone"
          label="Time zone"
          hint="Decides when a new day starts, wherever each of you is."
        >
          <select
            id="zone"
            className="select"
            disabled={isLocked}
            value={timeZone}
            onChange={(e) => void save({ timeZone: e.target.value })}
          >
            {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </Setting>
        <div className="pref">
          <div>
            Currency
            <small>Totals are in this one. It can’t change after the household is made.</small>
          </div>
          <div>{currency === "CAD" ? "Canadian dollars" : "US dollars"}</div>
        </div>
      </section>
      <section className="card prefs" aria-labelledby="for-you">
        <h2 id="for-you">Just for you</h2>
        <Setting id="sort" label="Order of categories" hint="In lists, menus and reports.">
          <select
            id="sort"
            className="select"
            value={sortInUse(records, me.userId)}
            onChange={(e) => void saveSort(e.target.value as CategorySort)}
          >
            {SORTS.filter(
              ({ value }) => value !== "custom" || hasCustomOrder(records.category),
            ).map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Setting>
      </section>
    </>
  );
}

interface SettingProps {
  id: string;
  label: string;
  hint: string;
  children: ReactNode;
}

const Setting = ({ id, label, hint, children }: SettingProps) => (
  <div className="pref">
    <label htmlFor={id}>
      {label}
      <small>{hint}</small>
    </label>
    {children}
  </div>
);
