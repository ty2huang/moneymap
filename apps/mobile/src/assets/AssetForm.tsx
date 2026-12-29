import {
  type AssetFields,
  type AssetProblems,
  type AssetValues,
  fieldsOf,
  type NewValue,
  neededOf,
  readAsset,
  STARTS,
  type StartsWith,
} from "@moneymap/client/assets/form";
import { ASSET_TYPES, valueEdit } from "@moneymap/client/data/assets";
import { changesTo } from "@moneymap/client/data/changes";
import type { Asset, AssetType, Edit, Records } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { currencySymbol } from "@moneymap/client/lib/money";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  saveEdits,
  useHasEditAccess,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { ownerOptions } from "../household/owners";
import { CantEdit } from "../records/CantEdit";
import { DateField } from "../ui/DateField";
import { Fields, InputField, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Segments } from "../ui/Segments";
import { toast } from "../ui/toast";
import { AssetTile } from "./AssetTile";
import { loanOptions } from "./loans";
import { MethodField } from "./MethodField";

const NEW = "new";
const TYPES = (Object.keys(ASSET_TYPES) as AssetType[]).map((key) => ({
  key,
  label: ASSET_TYPES[key].label,
  image: <AssetTile type={key} />,
}));

const STARTING = (Object.keys(STARTS) as StartsWith[]).map((key) => ({
  key,
  label: STARTS[key],
}));

export function AssetForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useHouseholdState((s) => s.records.asset.get(id));
  // As it was when the form opened, because someone else can change it meanwhile.
  const [asset] = useState(found);
  const canEdit = useHasEditAccess();
  if (!canEdit || (id !== NEW && !asset)) return <CantEdit what="asset" id={id} needs="" />;
  return <Form asset={asset ?? null} />;
}

// Null is for a new one.
function Form({ asset }: { asset: Asset | null }) {
  const router = useRouter();
  const { client, people } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const home = useHomeCurrency();
  const today = todayISO();
  const [fields, setFields] = useState(() => fieldsOf(asset, today));
  const [problems, setProblems] = useState<AssetProblems>({});
  const change = (patch: Partial<AssetFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblems({});
  };
  const needed = neededOf(asset, fields.startsWith, records);
  const close = () => router.back();

  function submit() {
    const read = readAsset(fields, asset, needed, today);
    if ("problems" in read) {
      setProblems(read.problems);
      return false;
    }
    close();
    const { name } = read.values;
    const edits = editsTo(asset, read.values, read.now, client.store.getState().records);
    if (edits.length) {
      void saveEdits(client, edits, { allOrNothing: true }).then((isSaved) => {
        if (isSaved) toast(`${asset ? "Saved" : "Added"} ${name}`);
      });
    }
    return true;
  }

  const amount = (key: "value" | "purchasePrice") => ({
    prefix: currencySymbol(home),
    placeholder: "0",
    inputMode: "decimal" as const,
    autoComplete: "off" as const,
    error: problems[key],
    value: fields[key],
    onChange: (text: string) => change({ [key]: text }),
  });
  return (
    <FormPage
      title={asset ? "Edit asset" : "Add an asset"}
      submitLabel={asset ? "Save changes" : "Save asset"}
      onSubmit={submit}
      onClose={close}
    >
      <Fields>
        <InputField
          label="Name"
          error={problems.name}
          placeholder="e.g. 42 Maple Ave or 2022 Toyota RAV4"
          autoComplete="off"
          autoCapitalize="words"
          autoFocus={!asset}
          maxLength={200}
          value={fields.name}
          onChange={(name) => change({ name })}
        />
        <SelectField<AssetType>
          label="Type"
          options={TYPES}
          value={fields.type}
          onChange={(type) => change({ type })}
        />
        <SelectField
          label="Owner"
          options={ownerOptions(people, asset?.ownerId ?? null)}
          value={fields.ownerId}
          onChange={(ownerId) => change({ ownerId })}
        />
      </Fields>
      {!asset && (
        <Segments
          options={STARTING}
          value={fields.startsWith}
          onChange={(startsWith) => change({ startsWith })}
        />
      )}
      {!asset && fields.startsWith === "value" ? (
        <Fields>
          <InputField label="Current value" {...amount("value")} />
          <DateField
            label="Valued on"
            error={problems.valuedOn}
            max={today}
            value={fields.valuedOn}
            onChange={(valuedOn) => change({ valuedOn })}
          />
          <MethodField value={fields.method} onChange={(method) => change({ method })} />
        </Fields>
      ) : (
        <Fields>
          <InputField
            label="Purchase price"
            isOptional={!needed.price}
            {...amount("purchasePrice")}
          />
          <DateField
            label="Purchase date"
            isOptional={!needed.date}
            canClear={!needed.date}
            error={problems.purchasedOn}
            max={today}
            value={fields.purchasedOn}
            onChange={(purchasedOn) => change({ purchasedOn })}
          />
        </Fields>
      )}
      <Fields>
        <SelectField
          label="Mortgage or loan"
          isOptional
          hint="To see how much of it is yours."
          options={loanOptions(records.account.values(), fields.loanId)}
          value={fields.loanId}
          onChange={(loanId) => change({ loanId })}
        />
      </Fields>
      <InputField
        label="Notes"
        isOptional
        multiline
        placeholder="Anything worth remembering"
        maxLength={5000}
        value={fields.notes}
        onChange={(notes) => change({ notes })}
      />
    </FormPage>
  );
}

function editsTo(
  opened: Asset | null,
  values: AssetValues,
  now: NewValue | null,
  records: Records,
): Edit[] {
  if (opened) {
    const changes = changesTo(opened, values);
    return changes ? [{ op: "update", kind: "asset", id: opened.id, ...changes }] : [];
  }
  const id = uuidv7();
  const record: Asset = { ...values, id, soldOn: null, soldPrice: null };
  return [
    { op: "create", kind: "asset", id, record },
    ...(now ? [valueEdit(id, now, records)] : []),
  ];
}
