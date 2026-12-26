import type { HouseholdSettings } from "@moneymap/client/data/model";
import { startText } from "@moneymap/client/data/startDate";
import { COUNTRIES, regionOf, zonesByRegion, zoneText } from "@moneymap/client/data/zones";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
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
import { useMemo, useState } from "react";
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
  if (!settings) return null;

  const save = (patch: Partial<HouseholdSettings>) =>
    saveEdits(client, [{ op: "update", kind: "householdSettings", id: "household", patch }]);
  const part = { settings, canEdit, onSave: save };
  return (
    <Page title="Preferences" onBack={() => router.back()}>
      <Txt look="label" style={styles.intro}>
        Shared by everyone in the household.
      </Txt>
      <StartDate {...part} />
      <TimeZone {...part} />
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

function TimeZone({ settings: { timeZone }, canEdit, onSave }: PartProps) {
  // Choosing one only lists its zones. Nothing changes until one of those is chosen.
  const [chosenRegion, setChosenRegion] = useState<string | null>(null);
  const regions = useMemo(() => zonesByRegion(timeZone), [timeZone]);
  const region = chosenRegion ?? regionOf(timeZone);
  const zones = regions.get(region) ?? [];
  const names = [...COUNTRIES, ...[...regions.keys()].filter((name) => !COUNTRIES.includes(name))];

  async function choose(zone: string) {
    if (!(await onSave({ timeZone: zone }))) return;
    setChosenRegion(null);
    toast(`Time zone saved. Today is ${fmtDate(todayISO())}.`);
  }
  return (
    <Part title="Time zone">
      <Fields>
        <SelectField
          label="Region"
          options={names.map((name) => ({ key: name, label: name }))}
          value={region}
          isDisabled={!canEdit}
          onChange={setChosenRegion}
        />
        <SelectField
          label="Time zone"
          options={zones.map((zone) => ({ key: zone, label: zoneText(zone) }))}
          value={timeZone}
          {...(!zones.includes(timeZone) && { text: "Choose…", isChosen: false })}
          isDisabled={!canEdit}
          onChange={(zone) => void choose(zone)}
        />
      </Fields>
      <Txt look="small" style={styles.hint}>
        Decides what day it is for everyone, wherever they are.
      </Txt>
    </Part>
  );
}

const styles = StyleSheet.create({
  intro: { paddingHorizontal: 4 },
  hint: { paddingHorizontal: 4 },
});
