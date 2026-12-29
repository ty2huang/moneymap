import type { Account } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { centsText, currencySymbol } from "@moneymap/client/lib/money";
import {
  blankTransfer,
  fieldsOf,
  problemOf,
  readTransfer,
  receivingOf,
  type TransferFields,
  type TransferProblem,
  withDate,
} from "@moneymap/client/transfers/form";
import {
  ELSEWHERE,
  isExchange,
  NEW_ROW,
  receivedIn,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { planFormEdit } from "@moneymap/client/transfers/rules";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { AccountBadge } from "../accounts/AccountBadge";
import { accountOptions } from "../accounts/options";
import {
  saveEdits,
  useHasEditAccess,
  useHousehold,
  useHouseholdState,
  useTransfers,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { DescriptionField } from "../records/DescriptionField";
import { BigAmount } from "../ui/BigAmount";
import { DateField } from "../ui/DateField";
import { Fields, InputField, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import type { Option } from "../ui/Sheet";
import { toast } from "../ui/toast";
import type { TransferData } from "./book";
import { withOwed } from "./owed";

type Params = {
  id: string;
  // For a new one.
  fromId?: string;
  toId?: string;
  // What the account that it goes to should get, in cents.
  owed?: string;
};

export function TransferForm() {
  const params = useLocalSearchParams<Params>();
  const { transfers: view } = useHousehold().views;
  const data = useTransfers();
  const canEdit = useHasEditAccess();
  const records = useHouseholdState((s) => s.records.account);
  // As it was when the form opened, because someone else can change it meanwhile.
  const [row] = useState(() => {
    const { id, toId, owed } = params;
    if (id !== NEW_ROW) return data.rows.find((r) => r.id === id);
    if (!data.accounts.some((a) => !a.disabledOn)) return undefined;
    const from = params.fromId ?? usualSource(data, toId ?? null, view.getState().accountId);
    const blank = blankTransfer(records, todayISO(), from, toId ?? null);
    if (!owed) return blank;
    return { ...blank, [isExchange(blank) ? "received" : "sent"]: Number(owed) };
  });
  if (canEdit && row) {
    return (
      <Form
        row={row}
        data={data}
        isToChosen={!row.isNew || row.toId !== null}
        owed={params.owed ? centsText(Number(params.owed)) : ""}
      />
    );
  }
  return <CantEdit what="transfer" id={params.id} needs="Add an account first." />;
}

// The account that a new transfer probably comes from: the one that the list is filtered to, or else the one that the last
// transfer to the same account came from, or the last of all.
function usualSource(
  { rows, accounts }: TransferData,
  toId: string | null,
  filteredTo: string | null,
): string | null {
  const isActive = (id: string | null) =>
    id !== toId && accounts.some((a) => a.id === id && !a.disabledOn);
  if (isActive(filteredTo)) return filteredTo;
  const usable = rows.filter(({ fromId }) => isActive(fromId));
  const last = usable.find((row) => row.toId === toId) ?? usable[0];
  return last?.fromId ?? accounts.find(({ id }) => isActive(id))?.id ?? null;
}

interface FormProps {
  row: TransferRow;
  data: TransferData;
  isToChosen: boolean;
  // As it would be typed, or empty.
  owed: string;
}

function Form({ row, data: { accounts, home }, owed, ...given }: FormProps) {
  const router = useRouter();
  const { client } = useHousehold();
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  // Money that leaves MoneyMap changes net worth, so someone has to say so.
  const [isToChosen, setIsToChosen] = useState(given.isToChosen);
  const [problem, setProblem] = useState<TransferProblem | null>(null);
  const change = (patch: Partial<TransferFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblem(null);
  };
  const close = () => router.back();
  const { sides, label, hint } = receivingOf(fields, row, accounts, home);
  const errorOf = (field: TransferProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function chooseFrom(fromId: string | null) {
    const next = { ...fields, fromId };
    const isOther = isExchange(receivingOf(next, row, accounts, home).sides);
    change({ fromId, ...(owed && withOwed(next, owed, isOther)) });
  }

  function submit(): boolean {
    const read = readTransfer(fields);
    const missing: TransferProblem | null = isToChosen
      ? null
      : { field: "to", message: "Choose where it went." };
    const found = "problem" in read ? read.problem : (missing ?? save(read.patch));
    setProblem(found);
    return !found;
  }

  function save(patch: TransferPatch): TransferProblem | null {
    const planned = planFormEdit(row, patch, client.store.getState().records);
    if ("error" in planned) return problemOf(planned.error);
    close();
    if (planned.edit) {
      void saveEdits(client, [planned.edit]).then((isSaved) => {
        if (isSaved) toast(isNew ? "Transfer added" : "Transfer saved");
      });
    }
    return null;
  }

  return (
    <FormPage
      title={isNew ? "Add a transfer" : "Edit transfer"}
      submitLabel={isNew ? "Save transfer" : "Save"}
      onSubmit={submit}
      onClose={close}
    >
      <BigAmount
        label="Amount"
        currency={sentIn(sides, home)}
        error={errorOf("sent")}
        autoFocus={isNew && row.sent === null}
        value={fields.sent}
        onChange={(sent) => change({ sent })}
      />
      <Fields>
        <SelectField<string | null>
          label="From"
          options={sideOptions(accounts, [row.fromId, fields.fromId])}
          text={sides.from?.name ?? ELSEWHERE}
          value={fields.fromId}
          onChange={chooseFrom}
        />
        <SelectField<string | null>
          label="To"
          error={errorOf("to")}
          options={sideOptions(accounts, [row.toId, fields.toId])}
          text={isToChosen ? (sides.to?.name ?? ELSEWHERE) : "Choose an account"}
          value={fields.toId}
          isChosen={isToChosen}
          onChange={(toId) => {
            setIsToChosen(true);
            change({ toId });
          }}
        />
      </Fields>
      <InputField
        label={label}
        testID="Amount received"
        isOptional
        prefix={currencySymbol(receivedIn(sides, home))}
        hint={hint}
        error={errorOf("received")}
        inputMode="decimal"
        autoComplete="off"
        placeholder={isExchange(sides) ? "" : fields.sent || centsText(0)}
        value={fields.received}
        onChange={(received) => change({ received })}
      />
      <Fields>
        <DateField
          label="Sent on"
          error={errorOf("date")}
          value={fields.date}
          onChange={(date) => change(withDate(fields, date))}
        />
        <DateField
          label="Arrived on"
          error={errorOf("receivedOn")}
          value={fields.receivedOn}
          onChange={(receivedOn) => change({ receivedOn })}
        />
        <DescriptionField
          value={fields.description}
          onChange={(description) => change({ description })}
        />
      </Fields>
    </FormPage>
  );
}

const sideOptions = (
  accounts: readonly Account[],
  keep: readonly (string | null)[],
): Option<string | null>[] => [
  {
    key: null,
    label: `${ELSEWHERE} (not in MoneyMap)`,
    image: <AccountBadge account={null} size={34} />,
  },
  ...accountOptions(accounts, { keep }),
];
