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
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { StyleSheet } from "react-native";
import {
  saveEdits,
  useCanEdit,
  useHousehold,
  useHouseholdState,
  useSettings,
} from "../household/household";
import { useShownAs } from "../household/page";
import { Part, Rows } from "../ui/Card";
import { Fields, SelectField } from "../ui/Field";
import { Page } from "../ui/Page";
import { Toggle } from "../ui/Toggle";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";

export function PreferencesPage() {
  useShownAs("preferences");
  const router = useRouter();
  const { client } = useHousehold();
  const settings = useSettings();
  const canEdit = useCanEdit();
  const canSuggest = useHouseholdState(canChooseSuggestion);
  if (!settings) return null;

  const save = (patch: Partial<HouseholdSettings>) =>
    saveEdits(client, [{ op: "update", kind: "householdSettings", id: "household", patch }]);
  return (
    <Page title="Preferences" onBack={() => router.back()}>
      <Txt look="label" style={styles.intro}>
        Shared by everyone in the household.
      </Txt>
      <StartDate settings={settings} canEdit={canEdit} onSave={save} />
      {canSuggest && <SuggestedCategory settings={settings} canEdit={canEdit} onSave={save} />}
    </Page>
  );
}

interface PartProps {
  settings: HouseholdSettings;
  canEdit: boolean;
  // Resolves to whether it was saved.
  onSave: (patch: Partial<HouseholdSettings>) => Promise<boolean>;
}

const KINDS = Object.entries(START_KINDS).map(([key, label]) => ({ key: key as StartKind, label }));

const optionOf = (start: string) => ({ key: start, label: startText(start) });

function StartDate({ settings, canEdit, onSave }: PartProps) {
  const records = useHouseholdState((s) => s.records);
  const months = useMemo(() => recordedMonths(records), [records]);
  const { startFrom, startSkips } = settings;
  const kind = kindOf(startFrom);

  async function save(patch: Partial<HouseholdSettings>) {
    if (await onSave(patch)) toast("Start date saved");
  }
  function chooseKind(next: StartKind) {
    if (next === kind) return;
    const patch = { startFrom: startOf(next, startFrom, months) };
    // With these there's still the year or month to choose, so it's too soon to say that it's saved.
    if (next === "year" || next === "month") void onSave(patch);
    else void save(patch);
  }
  const years = startYears(months, startFrom);
  const starts =
    kind === "year"
      ? years.map(optionOf)
      : years.flatMap((year) =>
          startMonthsIn(year, months, startFrom).map((month) => ({
            ...optionOf(month),
            group: year,
          })),
        );
  return (
    <Part title="Start date">
      <Fields>
        <SelectField
          label="Pages open with"
          options={KINDS}
          value={kind}
          isDisabled={!canEdit}
          onChange={chooseKind}
        />
        {startFrom && (kind === "year" || kind === "month") && (
          <SelectField
            label={kind === "year" ? "Starting in" : "Starting with"}
            options={starts}
            value={startFrom}
            isDisabled={!canEdit}
            onChange={(startFrom) => void save({ startFrom })}
          />
        )}
      </Fields>
      <Txt look="small" style={styles.hint}>
        For these pages. You can still look at earlier dates.
      </Txt>
      <Rows inset={48}>
        {DATED_PAGES.map(({ page, label, icon }) => (
          <Toggle
            key={page}
            icon={icon}
            label={label}
            isOn={!startSkips.includes(page)}
            isDisabled={!canEdit}
            onChange={(isOn) => void onSave({ startSkips: skipsWith(settings, page, isOn) })}
          />
        ))}
      </Rows>
    </Part>
  );
}

const SUGGESTION_OPTIONS = Object.entries(SUGGESTIONS).map(([key, label]) => ({
  key: key as CategorySuggestion,
  label,
}));

function SuggestedCategory({ settings, canEdit, onSave }: PartProps) {
  async function choose(categorySuggestion: CategorySuggestion) {
    if (categorySuggestion === settings.categorySuggestion) return;
    if (await onSave({ categorySuggestion })) toast("Suggested category saved");
  }
  return (
    <Part title="Suggested category">
      <Fields>
        <SelectField
          label="Which category"
          options={SUGGESTION_OPTIONS}
          value={settings.categorySuggestion}
          isDisabled={!canEdit}
          onChange={(key) => void choose(key)}
        />
      </Fields>
      <Txt look="small" style={styles.hint}>
        From your earlier transactions with the same name.
      </Txt>
    </Part>
  );
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: 4 },
  hint: { paddingHorizontal: 4 },
});
