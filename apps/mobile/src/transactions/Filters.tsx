import type { Flow } from "@moneymap/client/data/model";
import { centsText, parseMoney } from "@moneymap/client/lib/money";
import { numberError } from "@moneymap/client/lib/typedNumber";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { accountOptions } from "../accounts/options";
import { useHousehold } from "../household/household";
import { periodOf, periodOptions, periodText, quickPeriods } from "../lists/period";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { Choices } from "../ui/Choices";
import { Fields, InputField, SelectField } from "../ui/Field";
import { Chooser, type Option, Sheet, SheetBody } from "../ui/Sheet";
import type { TransactionData } from "./book";
import { categoryOptions } from "./options";
import { isWhole, NO_CATEGORY, NO_SUBCATEGORY, type TransactionView, wholeView } from "./view";

interface Props {
  data: TransactionData;
  view: TransactionView;
  // How many transactions it leaves.
  count: number;
  startFrom: string | null;
  today: string;
  onClose: () => void;
}

const TYPES: { key: Flow | null; label: string }[] = [
  { key: null, label: "All" },
  { key: "expense", label: "Expenses" },
  { key: "income", label: "Income" },
];
const REIMBURSED: { key: TransactionView["reimbursed"]; label: string }[] = [
  { key: null, label: "Any" },
  { key: "owed", label: "Still owed" },
  { key: "paidBack", label: "Paid back" },
];

export const categoryFilterOptions = (
  { categories }: TransactionData,
  chosen: string | null,
): Option<string | null>[] => [
  { key: null, label: "All categories" },
  { key: NO_CATEGORY, label: "No category" },
  { key: NO_SUBCATEGORY, label: "No subcategory" },
  ...categoryOptions(categories, "expense", chosen, "Expenses"),
  ...categoryOptions(categories, "income", chosen, "Income"),
];

// Every way to filter them. The list behind it changes along.
export function Filters({ data, view, count, startFrom, today, onClose }: Props) {
  const { transactions } = useHousehold().views;
  const [isChoosingDates, setIsChoosingDates] = useState(false);
  const [cleared, setCleared] = useState(0);
  const change = (patch: Partial<TransactionView>) => transactions.setState(patch);
  const period = periodOf(view.period, startFrom);
  const quick = quickPeriods(startFrom, today);
  const other = quick.every(({ key }) => key !== period)
    ? { key: period, label: periodText(period, startFrom, today) }
    : undefined;
  return (
    <Sheet
      title="Filter transactions"
      onClose={onClose}
      action={
        !isWhole(view) && (
          <TextLink
            label="Clear"
            onPress={() => {
              change({ ...wholeView, q: view.q });
              setCleared((n) => n + 1);
            }}
          />
        )
      }
    >
      <SheetBody>
        <Choices
          label="Dates"
          options={[...quick, { key: other?.key ?? "", label: other?.label ?? "Choose…" }]}
          value={period}
          onChoose={(key) => {
            if (key === (other?.key ?? "")) setIsChoosingDates(true);
            else change({ period: key });
          }}
        />
        <Choices
          label="Type"
          options={TYPES}
          value={view.type}
          onChoose={(type) => change({ type })}
        />
        <Choices
          label="Reimbursement"
          options={REIMBURSED}
          value={view.reimbursed}
          onChoose={(reimbursed) => change({ reimbursed })}
        />
        <Fields>
          <SelectField<string | null>
            label="Account"
            options={[
              { key: null, label: "All accounts" },
              ...accountOptions(data.accounts, { withDisabled: true }),
            ]}
            value={view.accountId}
            onChange={(accountId) => change({ accountId })}
          />
          <SelectField<string | null>
            label="Category"
            options={categoryFilterOptions(data, view.categoryId)}
            value={view.categoryId}
            onChange={(categoryId) => change({ categoryId })}
          />
        </Fields>
        <View key={cleared} style={styles.amounts}>
          <AmountBox label="At least" cents={view.least} onChange={(least) => change({ least })} />
          <AmountBox label="At most" cents={view.most} onChange={(most) => change({ most })} />
        </View>
        <ButtonRow>
          <Button
            label={
              count ? `Show ${count} transaction${count === 1 ? "" : "s"}` : "No transactions match"
            }
            onPress={onClose}
          />
        </ButtonRow>
      </SheetBody>
      {isChoosingDates && (
        <Chooser
          title="Dates"
          options={periodOptions(data.rows, startFrom, today)}
          chosen={period}
          onChoose={(key) => change({ period: key })}
          onClose={() => setIsChoosingDates(false)}
        />
      )}
    </Sheet>
  );
}

interface AmountProps {
  label: string;
  cents: number | null;
  onChange: (cents: number | null) => void;
}

function AmountBox({ label, cents, onChange }: AmountProps) {
  const [text, setText] = useState(cents === null ? "" : centsText(cents));
  const read = parseMoney(text);
  return (
    <View style={styles.amount}>
      <InputField
        label={label}
        inputMode="decimal"
        autoComplete="off"
        placeholder="Any amount"
        error={text.trim() && !read ? numberError(text, "Enter an amount.") : undefined}
        value={text}
        onChange={(typed) => {
          setText(typed);
          const cents = parseMoney(typed)?.cents;
          onChange(cents === undefined ? null : Math.abs(cents));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  amounts: { flexDirection: "row", gap: 10 },
  amount: { flex: 1 },
});
