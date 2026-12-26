import type { FilterItem } from "@moneymap/client/lib/filters";
import { useState } from "react";
import { useHouseholdState } from "../household/household";
import { Tile } from "../ui/Card";
import { Chip } from "../ui/Chip";
import { lookOf } from "../ui/hues";
import { MultiChooser } from "../ui/Sheet";

interface Props {
  choices: FilterItem[];
  // Left out for this person.
  hidden: readonly string[];
  onChange: (ticked: string[], among: FilterItem[]) => void;
}

function textFor(shown: readonly FilterItem[], count: number): string {
  const [only] = shown;
  if (shown.length === count) return "All categories";
  return only && shown.length === 1 ? only.label : `${shown.length} of ${count} categories`;
}

export function CategoryChip({ choices, hidden, onChange }: Props) {
  const categories = useHouseholdState((s) => s.records.category);
  // From when it opened, because a subcategory that's put back isn't a choice anymore.
  const [among, setAmong] = useState<FilterItem[] | null>(null);
  const shown = choices.filter(({ key }) => !hidden.includes(key));
  return (
    <>
      <Chip
        what="Categories"
        label={textFor(shown, choices.length)}
        isOn={shown.length < choices.length}
        onPress={() => setAmong(choices)}
      />
      {among && (
        <MultiChooser
          title="Categories"
          options={among.map(({ key, label, group }) => ({
            key,
            label,
            image: <Tile {...lookOf(categories.get(key))} size={32} />,
            ...(group && { group }),
          }))}
          chosen={among.filter(({ key }) => !hidden.includes(key)).map(({ key }) => key)}
          onChange={(ticked) => onChange(ticked, among)}
          onClose={() => setAmong(null)}
        />
      )}
    </>
  );
}
