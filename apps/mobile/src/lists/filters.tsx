import type { Account } from "@moneymap/client/data/model";
import type { ReportFilters } from "@moneymap/client/lib/filters";
import { useState } from "react";
import { Chip } from "../ui/Chip";
import { Chooser, type Option } from "../ui/Sheet";
import { ALL, type Period, periodOf, periodOptions, periodText, START } from "./period";
import { partText, type ReportPart } from "./view";

interface ChooserChipProps<K extends string | null> {
  // What it chooses, such as "Account".
  what: string;
  // What it says, if that's not the chosen option's name.
  text?: string;
  options: readonly Option<K>[];
  chosen: K;
  isOn: boolean;
  onChoose: (key: K) => void;
}

export function ChooserChip<K extends string | null>(props: ChooserChipProps<K>) {
  const { what, text, options, chosen, isOn, onChoose } = props;
  const [isOpen, setIsOpen] = useState(false);
  const label = text ?? options.find(({ key }) => key === chosen)?.label ?? what;
  return (
    <>
      <Chip label={label} what={what} isOn={isOn} onPress={() => setIsOpen(true)} />
      {isOpen && (
        <Chooser
          title={what}
          options={options}
          chosen={chosen}
          onChoose={onChoose}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}

interface DatesChipProps {
  rows: readonly { date: string }[];
  period: Period;
  startFrom: string | null;
  today: string;
  onChoose: (period: string) => void;
}

export function DatesChip({ rows, period, startFrom, today, onChoose }: DatesChipProps) {
  const chosen = periodOf(period, startFrom);
  return (
    <ChooserChip
      what="Dates"
      text={periodText(chosen, startFrom, today)}
      options={periodOptions(rows, startFrom, today)}
      chosen={chosen}
      isOn={chosen !== ALL && chosen !== START}
      onChoose={onChoose}
    />
  );
}

interface AccountChipProps {
  options: readonly Option[];
  accountId: string | null;
  onChoose: (accountId: string | null) => void;
}

export const AccountChip = ({ options, accountId, onChoose }: AccountChipProps) => (
  <ChooserChip<string | null>
    what="Account"
    {...(accountId === null && { text: "Account" })}
    options={[{ key: null, label: "All accounts" }, ...options]}
    chosen={accountId}
    isOn={accountId !== null}
    onChoose={onChoose}
  />
);

interface ReportPartChipProps<R> {
  part: ReportPart | null;
  filters: ReportFilters<R>;
  accounts: readonly Account[];
  onRemove: () => void;
}

// Shows only while the list is about an amount in a report.
export const ReportPartChip = <R,>(props: ReportPartChipProps<R>) => {
  const { part, filters, accounts, onRemove } = props;
  return (
    part && (
      <Chip
        what="Remove filter"
        label={partText(part, filters, accounts)}
        icon="x"
        isOn
        onPress={onRemove}
      />
    )
  );
};
