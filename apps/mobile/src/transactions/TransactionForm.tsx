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
import { categorySuggester, payeesOf, TYPES } from "@moneymap/client/transactions/payees";
import {
  blankTransaction,
  NEW_ROW,
  type TransactionPatch,
  type TransactionRow,
} from "@moneymap/client/transactions/rows";
import { planFormEdit } from "@moneymap/client/transactions/rules";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { accountOptions } from "../accounts/options";
import {
  saveEdits,
  useHasEditAccess,
  useHousehold,
  useSettings,
  useTransactions,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { DescriptionField } from "../records/DescriptionField";
import { BigAmount } from "../ui/BigAmount";
import { DateField } from "../ui/DateField";
import { Fields, InputField, Problem, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Segments } from "../ui/Segments";
import { Toggle } from "../ui/Toggle";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import type { TransactionData } from "./book";
import { CategoryPicker } from "./CategoryPicker";
import { subsByUse, suggestedCategories } from "./suggestions";

const FLOWS = (["expense", "income"] satisfies Flow[]).map((key) => ({ key, label: TYPES[key] }));
const MOST_SUGGESTIONS = 4;

type Params = {
  id: string;
  // For a new one.
  type?: Flow;
  accountId?: string;
};

export function TransactionForm() {
  const params = useLocalSearchParams<Params>();
  const { transactions: view } = useHousehold().views;
  const data = useTransactions();
  const canEdit = useHasEditAccess();
  // As it was when the form opened, because someone else can change it meanwhile.
  const [row] = useState(() => rowFor(params, data, view.getState().accountId));
  if (canEdit && row) return <Form row={row} data={data} isTypeGiven={Boolean(params.type)} />;
  return <CantEdit what="transaction" id={params.id} needs="Add an account first." />;
}

// Unless it's given, a new one goes in the account that the list is filtered to, or else in the one used last.
function rowFor(
  { id, type = "expense", accountId }: Params,
  { rows, accounts }: TransactionData,
  filteredTo: string | null,
) {
  if (id !== NEW_ROW) return rows.find((row) => row.id === id);
  const active = new Map(accounts.filter((a) => !a.disabledOn).map((a) => [a.id, a]));
  const lastUsed = rows.reduce<TransactionRow | undefined>(
    (last, row) => (active.has(row.accountId) && (!last || row.id > last.id) ? row : last),
    undefined,
  );
  const account =
    active.get(accountId ?? "") ??
    active.get(filteredTo ?? "") ??
    active.get(lastUsed?.accountId ?? "") ??
    [...active.values()][0];
  return account && { ...blankTransaction(todayISO(), account.id, account.currency), type };
}

const problemOrNull = (error: string | undefined, fields: TransactionFields) =>
  error === undefined ? null : problemOf(error, fields);

interface FormProps {
  row: TransactionRow;
  data: TransactionData;
  isTypeGiven: boolean;
}

function Form({ row, data, isTypeGiven }: FormProps) {
  const router = useRouter();
  const { client } = useHousehold();
  const { rows, categories, accounts } = data;
  const suggestBy = useSettings()?.categorySuggestion ?? "most-recent";
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [isTypeChosen, setIsTypeChosen] = useState(isTypeGiven);
  const [isTypingPayee, setIsTypingPayee] = useState(false);
  const [isOwedBack, setIsOwedBack] = useState(row.reimbursable > 0);
  const [problem, setProblem] = useState<TransactionProblem | null>(null);
  const change = (patch: Partial<TransactionFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblem(null);
  };
  const close = () => router.back();

  const isExpense = fields.type === "expense";
  const currency = accounts.find((a) => a.id === fields.accountId)?.currency ?? row.currency;
  const payee = isTypingPayee ? "" : fields.payee;
  const { type, categoryId } = fields;
  // These look through all transactions, which is too slow for each key that's typed.
  const suggested = useMemo(
    () => suggestedCategories(rows, categories, type, payee),
    [rows, categories, type, payee],
  );
  const subs = useMemo(
    () => subsByUse(rows, categories, categoryId, payee),
    [rows, categories, categoryId, payee],
  );
  const errorOf = (field: TransactionProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  const choosePayee = (payee: string) => {
    setIsTypingPayee(false);
    change(withPayee(payee, isTypeChosen));
  };
  const withPayee = (payee: string, isTypeKept: boolean): Partial<TransactionFields> => {
    if (!payee.trim() || payee === row.payee) return { payee };
    const now = { ...fields, amount: row.amount };
    const suggest = categorySuggester(rows, categories, suggestBy);
    return { payee, ...suggest(payee, now, isTypeKept) };
  };
  const changeAmount = (amount: string) =>
    change({
      amount,
      // Someone usually pays back all of it, until something else is typed there.
      ...(isOwedBack && fields.reimbursable === fields.amount && { reimbursable: amount }),
    });
  const changeOwedBack = (isOn: boolean) => {
    setIsOwedBack(isOn);
    change({ reimbursable: isOn ? fields.amount : "" });
  };

  function submit(): boolean {
    if (isExpense && isOwedBack && !fields.reimbursable.trim()) {
      setProblem({ field: "reimbursable", message: "Enter how much, or turn this off." });
      return false;
    }
    // Pressing the button doesn't take the keyboard away from the payee first. The page closes right after, so this
    // can't change the type anymore: nobody would see it.
    const now = isTypingPayee ? { ...fields, ...withPayee(fields.payee, true) } : fields;
    const read = readTransaction(now, row, accounts);
    const found = "problem" in read ? read.problem : problemOrNull(save(read.patch), now);
    setProblem(found);
    return !found;
  }

  function save(patch: TransactionPatch): string | undefined {
    const planned = planFormEdit(row, patch, client.store.getState().records);
    if ("error" in planned) return planned.error;
    close();
    if (planned.edit) {
      void saveEdits(client, [planned.edit]).then((isSaved) => {
        if (isSaved) toast(isNew ? "Transaction added" : "Transaction saved");
      });
    }
    return undefined;
  }

  return (
    <FormPage
      title={isNew ? "Add a transaction" : "Edit transaction"}
      submitLabel={isNew ? `Save ${isExpense ? "expense" : "income"}` : "Save"}
      onSubmit={submit}
      onClose={close}
    >
      <Segments
        options={FLOWS}
        value={fields.type}
        onChange={(type) => {
          setIsTypeChosen(true);
          change(setType(categories, fields, type));
        }}
      />
      <BigAmount
        label="Amount"
        currency={currency}
        error={errorOf("amount")}
        autoFocus={isNew}
        value={fields.amount}
        onChange={changeAmount}
      />
      <Payee
        label={isExpense ? "Paid to" : "Received from"}
        value={fields.payee}
        rows={rows}
        isTyping={isTypingPayee}
        onChange={(payee) => {
          setIsTypingPayee(true);
          change({ payee });
        }}
        onChoose={choosePayee}
      />
      <CategoryPicker
        book={categories}
        type={fields.type}
        suggested={suggested}
        subs={subs}
        categoryId={fields.categoryId}
        onChange={(categoryId) => change({ categoryId })}
      />
      <Fields>
        <SelectField
          label="Account"
          error={errorOf("account")}
          options={accountOptions(accounts, { keep: [row.accountId, fields.accountId] })}
          value={fields.accountId}
          onChange={(accountId) => change({ accountId })}
        />
        <DateField
          label="Date"
          error={errorOf("date")}
          value={fields.date}
          onChange={(date) => change({ date })}
        />
        {isExpense && (
          <View>
            <Toggle
              label="Someone will pay me back"
              testID="Reimbursable"
              isOn={isOwedBack}
              onChange={changeOwedBack}
            />
            {isOwedBack ? (
              <View style={styles.back}>
                <InputField
                  label="How much of it"
                  testID="Reimbursable amount"
                  isTinted
                  prefix={currencySymbol(currency)}
                  error={errorOf("reimbursable")}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={fields.reimbursable}
                  onChange={(reimbursable) => change({ reimbursable })}
                />
              </View>
            ) : (
              errorOf("reimbursable") && (
                <View style={styles.back}>
                  <Problem text={errorOf("reimbursable") ?? ""} />
                </View>
              )
            )}
          </View>
        )}
        <DescriptionField
          value={fields.description}
          onChange={(description) => change({ description })}
        />
      </Fields>
    </FormPage>
  );
}

interface PayeeProps {
  label: string;
  value: string;
  rows: readonly TransactionRow[];
  isTyping: boolean;
  onChange: (payee: string) => void;
  // Picked from the suggestions, or done typing.
  onChoose: (payee: string) => void;
}

function Payee({ label, value, rows, isTyping, onChange, onChoose }: PayeeProps) {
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
      label={label}
      testID="Payee"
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
  back: { paddingHorizontal: 16, paddingBottom: 14 },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6, marginBottom: 2 },
  suggestion: {
    maxWidth: "100%",
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: colors.surface3,
  },
  pressed: { backgroundColor: colors.borderStrong },
});
