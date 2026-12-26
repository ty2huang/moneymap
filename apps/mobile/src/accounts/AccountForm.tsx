import {
  type AccountFields,
  type AccountProblems,
  fieldsOf,
  readAccount,
} from "@moneymap/client/accounts/accountFields";
import { ACCOUNT_TYPES, groupOf, isOwed } from "@moneymap/client/data/accounts";
import { changesTo } from "@moneymap/client/data/changes";
import type { Account, AccountType, Edit } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { currencySymbol } from "@moneymap/client/lib/money";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";
import {
  saveEdits,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { DateField } from "../ui/DateField";
import { Fields, InputField, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { toast } from "../ui/toast";
import { typeOptions } from "./typeOptions";

const NEW = "new";
const JOINT = "";
const CURRENCIES = [
  { key: "CAD", label: "CAD" },
  { key: "USD", label: "USD" },
] as const;

type Params = {
  id: string;
  // For a new one.
  type?: AccountType;
};

export function AccountForm() {
  const { id, type } = useLocalSearchParams<Params>();
  const found = useHouseholdState((s) => s.records.account.get(id));
  // As it was when the form opened, because someone else can change it meanwhile.
  const [account] = useState(found);
  const canEdit = useCanEdit();
  if (!canEdit || (id !== NEW && !account)) return <CantEdit what="account" id={id} needs="" />;
  return <Form account={account ?? null} type={type} />;
}

interface FormProps {
  // Null for a new one.
  account: Account | null;
  type: AccountType | undefined;
}

function Form({ account, type }: FormProps) {
  const router = useRouter();
  const { client, people } = useHousehold();
  const home = useHomeCurrency();
  const trades = useHouseholdState((s) => s.records.trade);
  const assets = useHouseholdState((s) => s.records.asset);
  const today = todayISO();
  const [fields, setFields] = useState(() => ({
    ...fieldsOf(account, home, today),
    ...(type && { type }),
  }));
  const [problems, setProblems] = useState<AccountProblems>({});
  const change = (patch: Partial<AccountFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblems({});
  };
  const close = () => router.back();
  const group = groupOf(fields);
  const owed = isOwed(group);
  const owners = people.filter((p) => !p.hasLeft || p.userId === account?.ownerId);
  const isFormerOwner = fields.ownerId && !owners.some((p) => p.userId === fields.ownerId);

  function submit() {
    const read = readAccount(fields, today, account, {
      hasTrades: account !== null && [...trades.values()].some((t) => t.accountId === account.id),
      hasAsset: account !== null && [...assets.values()].some((a) => a.loanId === account.id),
    });
    if ("problems" in read) {
      setProblems(read.problems);
      return false;
    }
    close();
    void save(read.values);
    return true;
  }

  async function save(values: Omit<Account, "id" | "disabledOn">) {
    const edit = editTo(account, values);
    if (edit && (await saveEdits(client, [edit]))) {
      toast(`${account ? "Saved" : "Added"} ${values.name}`);
    }
  }

  return (
    <FormPage
      title={account ? "Edit account" : "Add an account"}
      submitLabel={account ? "Save changes" : "Save account"}
      onSubmit={submit}
      onClose={close}
    >
      <Fields>
        <InputField
          label="Account name"
          error={problems.name}
          placeholder="e.g. Everyday Chequing"
          autoComplete="off"
          autoCapitalize="words"
          autoFocus={!account}
          maxLength={200}
          value={fields.name}
          onChange={(name) => change({ name })}
        />
        <SelectField<AccountType>
          label="Type"
          error={problems.type}
          options={typeOptions}
          text={ACCOUNT_TYPES[fields.type].label}
          value={fields.type}
          onChange={(type) => change({ type })}
        />
      </Fields>
      <Fields>
        <DateField
          label="Date added"
          hint="Earlier transactions don’t change the balance."
          error={problems.startOn}
          max={today}
          value={fields.startOn}
          onChange={(startOn) => change({ startOn })}
        />
        <InputField
          label={`${owed ? "Owed" : "Balance"} at the start of that day`}
          hint={
            owed
              ? "Enter what you owe as a positive number."
              : "Use a negative number if the account is overdrawn."
          }
          error={problems.startBalance}
          prefix={currencySymbol(fields.currency)}
          // iOS's keyboards for numbers have no minus, and Android doesn't have the one with punctuation.
          keyboardType={
            owed ? "decimal-pad" : Platform.OS === "ios" ? "numbers-and-punctuation" : "numeric"
          }
          placeholder="0.00"
          autoComplete="off"
          value={fields.startBalance}
          onChange={(startBalance) => change({ startBalance })}
        />
        {!account && (
          <SelectField
            label="Currency"
            options={CURRENCIES}
            value={fields.currency}
            onChange={(currency) => change({ currency })}
          />
        )}
      </Fields>
      <Fields>
        <SelectField
          label="Owner"
          options={[
            { key: JOINT, label: "Joint (shared)" },
            ...owners.map(({ userId, name }) => ({ key: userId, label: name })),
            ...(isFormerOwner ? [{ key: fields.ownerId, label: "Former member" }] : []),
          ]}
          value={fields.ownerId}
          onChange={(ownerId) => change({ ownerId })}
        />
        <InputField
          label="Institution"
          isOptional
          placeholder="e.g. Tangerine"
          autoComplete="off"
          autoCapitalize="words"
          maxLength={200}
          value={fields.institution}
          onChange={(institution) => change({ institution })}
        />
        <InputField
          label="Last 4 digits"
          isOptional
          error={problems.last4}
          placeholder="1234"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={fields.last4}
          onChange={(last4) => change({ last4 })}
        />
        {group === "credit" && (
          <InputField
            label="Credit limit"
            isOptional
            prefix={currencySymbol(fields.currency)}
            error={problems.creditLimit}
            inputMode="decimal"
            placeholder="0"
            autoComplete="off"
            value={fields.creditLimit}
            onChange={(creditLimit) => change({ creditLimit })}
          />
        )}
        {owed && (
          <InputField
            label="Interest rate"
            isOptional
            suffix="%"
            error={problems.interestRate}
            inputMode="decimal"
            placeholder="0.00"
            autoComplete="off"
            value={fields.interestRate}
            onChange={(interestRate) => change({ interestRate })}
          />
        )}
      </Fields>
    </FormPage>
  );
}

// Null if nothing changed.
function editTo(opened: Account | null, values: Omit<Account, "id" | "disabledOn">): Edit | null {
  if (!opened) {
    const id = uuidv7();
    return { op: "create", kind: "account", id, record: { ...values, id, disabledOn: null } };
  }
  const changes = changesTo(opened, values);
  return changes && { op: "update", kind: "account", id: opened.id, ...changes };
}
