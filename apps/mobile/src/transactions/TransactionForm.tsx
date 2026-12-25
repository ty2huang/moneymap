import type { Flow } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { currencySymbol } from "@moneymap/client/lib/money";
import { setType } from "@moneymap/client/transactions/categories";
import {
  fieldsOf,
  problemOf,
  readTransaction,
  type TransactionFields,
  type TransactionProblem,
} from "@moneymap/client/transactions/form";
import { payeesOf, TYPES, usualCategory } from "@moneymap/client/transactions/payees";
import {
  blankTransaction,
  NEW_ROW,
  type TransactionPatch,
  type TransactionRow,
} from "@moneymap/client/transactions/rows";
import { planEdit } from "@moneymap/client/transactions/rules";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { saveEdits, useCanEdit, useHousehold, useHouseholdState } from "../household/household";
import { Button, ButtonRow } from "../ui/Button";
import { confirm } from "../ui/confirm";
import { DateField } from "../ui/DateField";
import { InputField, Segments, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import type { TransactionData } from "./book";
import { accountOptions, categoryOptions } from "./options";

const FLOWS = (["expense", "income"] satisfies Flow[]).map((key) => ({ key, label: TYPES[key] }));
const MOST_SUGGESTIONS = 4;

export function TransactionForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { book, view } = useHousehold();
  const data = useHouseholdState(book);
  const canEdit = useCanEdit();
  // As it was when the form opened, because someone else can change it meanwhile.
  const [row] = useState(() => rowFor(id, data, view.getState().accountId));
  return row && (canEdit || !row.isNew) ? (
    <Form row={row} data={data} />
  ) : (
    <Redirect href="/transactions" />
  );
}

// New ones go in the account that the list is filtered to, or else in the one used last.
function rowFor(id: string, { rows, accounts }: TransactionData, filteredTo: string | null) {
  if (id !== NEW_ROW) return rows.find((row) => row.id === id);
  const active = new Map(accounts.filter((a) => !a.disabledOn).map((a) => [a.id, a]));
  const lastUsed = rows.reduce<TransactionRow | undefined>(
    (last, row) => (active.has(row.accountId) && (!last || row.id > last.id) ? row : last),
    undefined,
  );
  const account =
    active.get(filteredTo ?? "") ??
    active.get(lastUsed?.accountId ?? "") ??
    [...active.values()][0];
  return account && blankTransaction(todayISO(), account.id, account.currency);
}

function Form({ row, data }: { row: TransactionRow; data: TransactionData }) {
  const router = useRouter();
  const { client } = useHousehold();
  const canEdit = useCanEdit();
  const { rows, categories, accounts } = data;
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [isTypeChosen, setIsTypeChosen] = useState(false);
  const [isTypingPayee, setIsTypingPayee] = useState(false);
  const [problem, setProblem] = useState<TransactionProblem | null>(null);
  const change = (patch: Partial<TransactionFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblem(null);
  };
  const close = () => router.back();

  const isExpense = fields.type === "expense";
  const account = accounts.find((a) => a.id === fields.accountId);
  const symbol = currencySymbol(account?.currency ?? row.currency);
  const errorOf = (field: TransactionProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  const choosePayee = (payee: string) => {
    setIsTypingPayee(false);
    change(withPayee(payee));
  };
  const withPayee = (payee: string) => ({
    payee,
    ...usualCategory(rows, payee, { ...fields, amount: row.amount }, isTypeChosen),
  });

  function submit() {
    // Pressing the button doesn't take the keyboard away from the payee first.
    const now = isTypingPayee ? { ...fields, ...withPayee(fields.payee) } : fields;
    const read = readTransaction(now, row, accounts);
    if ("problem" in read) return setProblem(read.problem);
    const error = save(read.patch);
    if (error) setProblem(problemOf(error, now));
  }

  function save(patch: TransactionPatch): string | undefined {
    const planned = planEdit(isNew ? null : row.id, row, patch, client.store.getState().records);
    if ("error" in planned) return planned.error;
    close();
    if (planned.edit) {
      void saveEdits(client, [planned.edit]).then((isSaved) => {
        if (isSaved) toast(isNew ? "Transaction added" : "Transaction saved");
      });
    }
    return undefined;
  }

  const askToDelete = () =>
    confirm({
      title: "Delete this transaction?",
      text: `${row.payee || "It"} will be removed for everyone in the household.${row.linked > 0 ? " Its reimbursement links will be removed too." : ""}`,
      action: "Delete",
      isDanger: true,
      onConfirm() {
        close();
        void saveEdits(client, [{ op: "delete", kind: "transaction", id: row.id }]).then(
          (isSaved) => isSaved && toast("Transaction deleted"),
        );
      },
    });

  return (
    <FormPage
      title={isNew ? "Add transaction" : canEdit ? "Edit transaction" : "Transaction"}
      submitLabel={canEdit ? (isNew ? "Add transaction" : "Save") : undefined}
      onSubmit={submit}
      onClose={close}
    >
      <View style={styles.fields} pointerEvents={canEdit ? "auto" : "none"}>
        <Segments
          options={FLOWS}
          value={fields.type}
          onChange={(type) => {
            setIsTypeChosen(true);
            change(setType(categories, fields, type));
          }}
        />
        <InputField
          label="Amount"
          prefix={symbol}
          error={errorOf("amount")}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          autoFocus={isNew}
          value={fields.amount}
          onChange={(amount) => change({ amount })}
        />
        <Payee
          value={fields.payee}
          rows={rows}
          isTyping={isTypingPayee}
          onChange={(payee) => {
            setIsTypingPayee(true);
            change({ payee });
          }}
          onChoose={choosePayee}
        />
        <SelectField<string | null>
          label="Category"
          options={[
            { key: null, label: "Uncategorized" },
            ...categoryOptions(categories, fields.type, fields.categoryId),
          ]}
          text={categories.pathOf(fields.categoryId) || "Uncategorized"}
          value={fields.categoryId}
          onChange={(categoryId) => change({ categoryId })}
        />
        <DateField
          label="Date"
          error={errorOf("date")}
          value={fields.date}
          onChange={(date) => change({ date })}
        />
        <SelectField
          label="Account"
          error={errorOf("account")}
          options={accountOptions(accounts, { keep: [row.accountId, fields.accountId] })}
          value={fields.accountId}
          onChange={(accountId) => change({ accountId })}
        />
        <InputField
          label="Description"
          isOptional
          maxLength={5000}
          value={fields.description}
          onChange={(description) => change({ description })}
        />
        {isExpense && (
          <InputField
            label="Reimbursable"
            isOptional
            hint="The part someone will pay you back."
            prefix={symbol}
            error={errorOf("reimbursable")}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={fields.reimbursable}
            onChange={(reimbursable) => change({ reimbursable })}
          />
        )}
      </View>
      {!isNew && canEdit && (
        <ButtonRow>
          <Button label="Delete" look="danger" icon="trash" onPress={askToDelete} />
        </ButtonRow>
      )}
    </FormPage>
  );
}

interface PayeeProps {
  value: string;
  rows: readonly TransactionRow[];
  isTyping: boolean;
  onChange: (payee: string) => void;
  // Picked from the suggestions, or done typing.
  onChoose: (payee: string) => void;
}

function Payee({ value, rows, isTyping, onChange, onChoose }: PayeeProps) {
  const text = value.trim().toLowerCase();
  const suggestions =
    isTyping && text
      ? payeesOf(rows)
          .map(({ payee }) => payee)
          .filter((payee) => payee.toLowerCase().includes(text) && payee.toLowerCase() !== text)
          .slice(0, MOST_SUGGESTIONS)
      : [];
  return (
    <InputField
      label="Paid to / from"
      autoComplete="off"
      autoCapitalize="words"
      maxLength={500}
      value={value}
      onChange={onChange}
      onEndEditing={() => isTyping && onChoose(value)}
    >
      {suggestions.length > 0 && (
        <View style={styles.suggestions}>
          {suggestions.map((payee) => (
            <Pressable
              key={payee}
              accessibilityRole="button"
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
              onPress={() => onChoose(payee)}
            >
              <Txt look="label" numberOfLines={1}>
                {payee}
              </Txt>
            </Pressable>
          ))}
        </View>
      )}
    </InputField>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 18 },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  suggestion: {
    maxWidth: "100%",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: colors.surface3,
  },
  pressed: { backgroundColor: colors.border },
});
