import type { DatedPage, HouseholdSettings, Records } from "@moneymap/client/data/model";
import { startText } from "@moneymap/client/data/startDate";
import { COUNTRIES, regionOf, zonesByRegion, zoneText } from "@moneymap/client/data/zones";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { monthsOf, startMonthOf } from "@moneymap/client/lib/months";
import type { IconName } from "@moneymap/client/look/icons";
import { useState } from "react";
import { saveEdits, useHousehold, useHouseholdState, useSettings } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";

const PAGES: { page: DatedPage; label: string; icon: IconName }[] = [
  { page: "transactions", label: "Transactions", icon: "list" },
  { page: "transfers", label: "Transfers", icon: "transfer" },
  { page: "investments", label: "Investments", icon: "trending" },
  { page: "incomeExpenses", label: "Income & expenses", icon: "bars" },
  { page: "netWorth", label: "Net worth", icon: "lineChart" },
];

export function PreferencesPage() {
  const { client } = useHousehold();
  const settings = useSettings();
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  if (!settings) return null;

  const save = (patch: Partial<HouseholdSettings>) =>
    saveEdits(client, [{ op: "update", kind: "householdSettings", id: "household", patch }]);
  return (
    <div className="hh-page">
      <PageHeader
        title="Preferences"
        subtitle="Shared by everyone in the household."
        canEdit={canEdit}
      />
      <div className="stack">
        <StartDate settings={settings} canEdit={canEdit} onSave={save} />
        <TimeZone settings={settings} canEdit={canEdit} onSave={save} />
      </div>
    </div>
  );
}

interface CardProps {
  settings: HouseholdSettings;
  canEdit: boolean;
  // Resolves to whether it was saved.
  onSave: (patch: Partial<HouseholdSettings>) => Promise<boolean>;
}

type Kind = "all" | "this-year" | "last-12" | "year" | "month";

function kindOf(from: string | null): Kind {
  if (!from) return "all";
  if (from === "this-year" || from === "last-12") return from;
  return from.length === 4 ? "year" : "month";
}

function recordedMonths({ transaction, transfer, trade }: Records): string[] {
  const today = todayISO();
  const dates = [transaction, transfer, trade].flatMap((records) =>
    [...records.values()].map(({ date }) => date).filter((date) => date <= today),
  );
  return monthsOf(dates.length ? dates : [today]);
}

function StartDate({ settings, canEdit, onSave }: CardProps) {
  const months = recordedMonths(useHouseholdState((s) => s.records));
  const { startFrom, startSkips } = settings;
  const kind = kindOf(startFrom);

  async function save(patch: Partial<HouseholdSettings>) {
    if (await onSave(patch)) toast("Start date saved");
  }
  function chooseKind(next: Kind) {
    if (next === "all") return save({ startFrom: null });
    if (next !== "year" && next !== "month") return save({ startFrom: next });
    // As near as it can be to where pages start now.
    const start = startFrom ? startMonthOf(startFrom) : "";
    const month = months.find((m) => m >= start) ?? todayISO().slice(0, 7);
    // There's still the year or month to choose, so it's too soon to say that it's saved.
    return onSave({ startFrom: next === "year" ? month.slice(0, 4) : month });
  }

  // What's chosen is there even if its records have gone since.
  const newestFirst = (list: string[]) => [...new Set([...list, startFrom ?? ""])].sort().reverse();
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const option = (value: string) => (
    <option key={value} value={value}>
      {startText(value)}
    </option>
  );
  return (
    <section className="card" aria-labelledby="start-title">
      <header className="card-header">
        <div>
          <h2 id="start-title">Start date</h2>
          <p>The dates pages open with. Earlier ones are still there to look at.</p>
        </div>
      </header>
      <div className="card-body start-from">
        <select
          className="select"
          aria-labelledby="start-title"
          disabled={!canEdit}
          value={kind}
          onChange={(e) => void chooseKind(e.target.value as Kind)}
        >
          <option value="all">All dates</option>
          <option value="this-year">This year</option>
          <option value="last-12">Last 12 months</option>
          <hr />
          <option value="year">A specific year</option>
          <option value="month">A specific month</option>
        </select>
        {startFrom && (kind === "year" || kind === "month") && (
          <select
            className="select"
            aria-label={kind === "year" ? "Year" : "Month"}
            disabled={!canEdit}
            value={startFrom}
            onChange={(e) => void save({ startFrom: e.target.value })}
          >
            {kind === "year"
              ? newestFirst(years).map(option)
              : newestFirst([...years, startFrom.slice(0, 4)])
                  .filter((year) => year.length === 4)
                  .map((year) => (
                    <optgroup key={year} label={year}>
                      {newestFirst(months)
                        .filter((month) => month.startsWith(year))
                        .map(option)}
                    </optgroup>
                  ))}
          </select>
        )}
      </div>
      <fieldset className="pref-pages">
        <legend>Apply to</legend>
        {PAGES.map(({ page, label, icon }) => (
          <label key={page} className="switch pref-page">
            <span className="group-icon">
              <Icon name={icon} size={16} />
            </span>
            <span className="pref-name">{label}</span>
            <span className="pref-all">All dates</span>
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={!startSkips.includes(page)}
              onChange={(e) =>
                void onSave({
                  startSkips: e.target.checked
                    ? startSkips.filter((x) => x !== page)
                    : [...startSkips, page],
                })
              }
            />
            <span className="switch-track" aria-hidden="true" />
          </label>
        ))}
      </fieldset>
    </section>
  );
}

function TimeZone({ settings, canEdit, onSave }: CardProps) {
  const { timeZone } = settings;
  // Choosing one only lists its zones. Nothing changes until one of those is chosen.
  const [chosenRegion, setRegion] = useState<string | null>(null);
  const regions = zonesByRegion(timeZone);
  const region = chosenRegion ?? regionOf(timeZone);
  const zones = regions.get(region) ?? [];
  const others = [...regions.keys()].filter((name) => !COUNTRIES.includes(name));

  async function choose(zone: string) {
    if (!(await onSave({ timeZone: zone }))) return;
    setRegion(null);
    toast(`Time zone saved. Today is ${fmtDate(todayISO())}.`);
  }
  return (
    <section className="card" aria-labelledby="zone-title">
      <header className="card-header">
        <div>
          <h2 id="zone-title">Time zone</h2>
          <p>Decides what day it is for everyone, wherever they are.</p>
        </div>
      </header>
      <div className="card-body start-from zone-pick">
        <select
          className="select"
          aria-label="Region"
          disabled={!canEdit}
          value={region}
          onChange={(e) => setRegion(e.target.value)}
        >
          {COUNTRIES.map((name) => (
            <option key={name}>{name}</option>
          ))}
          <hr />
          {others.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          className="select"
          aria-label="Time zone"
          disabled={!canEdit}
          value={zones.includes(timeZone) ? timeZone : ""}
          onChange={(e) => void choose(e.target.value)}
        >
          {!zones.includes(timeZone) && (
            <option value="" disabled>
              Choose…
            </option>
          )}
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zoneText(zone)}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
