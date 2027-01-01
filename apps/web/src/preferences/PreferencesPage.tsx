import { canEditRecords } from "@moneymap/client/data/client";
import type { CategorySuggestion, HouseholdSettings } from "@moneymap/client/data/model";
import { startText } from "@moneymap/client/data/startDate";
import { canChooseSuggestion, SUGGESTIONS } from "@moneymap/client/preferences/categorySuggestion";
import {
  DATED_PAGES,
  kindOf,
  recordedMonths,
  START_KINDS,
  type StartKind,
  skipsWith,
  startMonthsIn,
  startOf,
  startYears,
} from "@moneymap/client/preferences/startDate";
import { saveEdits, useHousehold, useHouseholdState, useSettings } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";

export function PreferencesPage() {
  const { client } = useHousehold();
  const settings = useSettings();
  const canEdit = useHouseholdState(canEditRecords);
  const canSuggest = useHouseholdState(canChooseSuggestion);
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
        {canSuggest && <SuggestedCategory settings={settings} canEdit={canEdit} onSave={save} />}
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

function StartDate({ settings, canEdit, onSave }: CardProps) {
  const months = recordedMonths(useHouseholdState((s) => s.records));
  const { startFrom, startSkips } = settings;
  const kind = kindOf(startFrom);

  async function save(patch: Partial<HouseholdSettings>) {
    if (await onSave(patch)) toast("Start date saved");
  }
  function chooseKind(next: StartKind) {
    const patch = { startFrom: startOf(next, startFrom, months) };
    // With these there's still the year or month to choose, so it's too soon to say that it's saved.
    return next === "year" || next === "month" ? onSave(patch) : save(patch);
  }

  const years = startYears(months, startFrom);
  const kindOption = (value: StartKind) => (
    <option key={value} value={value}>
      {START_KINDS[value]}
    </option>
  );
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
      <div className="card-body pref-choice">
        <select
          className="select"
          aria-labelledby="start-title"
          disabled={!canEdit}
          value={kind}
          onChange={(e) => void chooseKind(e.target.value as StartKind)}
        >
          {(["all", "this-year", "last-12"] as const).map(kindOption)}
          <hr />
          {(["year", "month"] as const).map(kindOption)}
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
              ? years.map(option)
              : years.map((year) => (
                  <optgroup key={year} label={year}>
                    {startMonthsIn(year, months, startFrom).map(option)}
                  </optgroup>
                ))}
          </select>
        )}
      </div>
      <fieldset className="pref-pages">
        <legend>Apply to</legend>
        {DATED_PAGES.map(({ page, label, icon }) => (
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
                void onSave({ startSkips: skipsWith(settings, page, e.target.checked) })
              }
            />
            <span className="switch-track" aria-hidden="true" />
          </label>
        ))}
      </fieldset>
    </section>
  );
}

function SuggestedCategory({ settings, canEdit, onSave }: CardProps) {
  async function choose(categorySuggestion: CategorySuggestion) {
    if (await onSave({ categorySuggestion })) toast("Suggested category saved");
  }
  return (
    <section className="card" aria-labelledby="suggestion-title">
      <header className="card-header">
        <div>
          <h2 id="suggestion-title">Suggested category</h2>
          <p>Filled in from your earlier transactions with the same name.</p>
        </div>
      </header>
      <div className="card-body pref-choice">
        <select
          className="select"
          aria-labelledby="suggestion-title"
          disabled={!canEdit}
          value={settings.categorySuggestion}
          onChange={(e) => void choose(e.target.value as CategorySuggestion)}
        >
          {Object.entries(SUGGESTIONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
