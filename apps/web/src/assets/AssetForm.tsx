import {
  type AssetProblems,
  type AssetValues,
  fieldsOf,
  type NewValue,
  neededOf,
  readAsset,
  STARTS,
  type StartsWith,
} from "@moneymap/client/assets/form";
import { ASSET_TYPES, worthOf } from "@moneymap/client/data/assets";
import type { Asset, AssetType } from "@moneymap/client/data/model";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { useState } from "react";
import { useHousehold, useHouseholdState } from "../app/household";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { LoanSelect } from "./loan";
import { MethodSelect } from "./ValueDialog";

const STARTING = (Object.keys(STARTS) as StartsWith[]).map((value) => ({
  value,
  label: STARTS[value],
}));

interface Props {
  // Null to add one.
  asset: Asset | null;
  home: Currency;
  onSave: (values: AssetValues, now: NewValue | null) => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

export function AssetForm({ asset, home, onSave, ...dialog }: Props) {
  const { people } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const worth = asset && worthOf(asset, records);
  const today = todayISO();
  const [fields, setFields] = useState(() => fieldsOf(asset, today));
  const [problems, setProblems] = useState<AssetProblems>({});
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));
  const needed = neededOf(asset, fields.startsWith, records);
  const owners = people.filter((p) => !p.hasLeft || p.userId === asset?.ownerId);
  const isFormerOwner = fields.ownerId && !owners.some((p) => p.userId === fields.ownerId);

  function submit() {
    const read = readAsset(fields, asset, needed, today);
    if ("problems" in read) {
      setProblems(read.problems);
      focusFirstError();
      return;
    }
    onSave(read.values, read.now);
  }

  const amountField = (label: string, key: "purchasePrice" | "value", isOptional = false) => (
    <Field label={label} prefix={home} isOptional={isOptional} error={problems[key]}>
      {(field) => (
        <input
          {...field}
          className="input"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={fields[key]}
          onChange={(e) => change({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <RecordDialog
      title={asset ? "Edit asset" : "Add an asset"}
      description={asset ? asset.name : "Something you own that holds value."}
      size="lg"
      submitLabel={asset ? "Save changes" : "Add asset"}
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-grid">
        <Field label="Name" isWide error={problems.name}>
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              placeholder="e.g. 42 Maple Ave or 2022 Toyota RAV4"
              autoComplete="off"
              maxLength={200}
              value={fields.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          )}
        </Field>
        <Field label="Type">
          {(field) => (
            <select
              {...field}
              className="select"
              value={fields.type}
              onChange={(e) => change({ type: e.target.value as AssetType })}
            >
              {Object.entries(ASSET_TYPES).map(([type, { label }]) => (
                <option key={type} value={type}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Owner">
          {(field) => (
            <select
              {...field}
              className="select"
              value={fields.ownerId}
              onChange={(e) => change({ ownerId: e.target.value })}
            >
              <option value="">Joint (shared)</option>
              {owners.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
              {isFormerOwner && <option value={fields.ownerId}>Former member</option>}
            </select>
          )}
        </Field>
        {asset ? (
          <div className="note-row span-2">
            <Icon name="info" size={16} />
            <span>
              {worth ? (
                <>
                  Value is <strong>{money(worth.value, home)}</strong>
                  {worth.date && ` as of ${fmtDate(worth.date)}`}.
                </>
              ) : (
                "It has no value yet."
              )}{" "}
              Use <strong>Update value</strong> to record a new valuation and keep the history.
            </span>
          </div>
        ) : (
          <div className="span-2">
            <Segmented
              label="What to enter"
              name="startsWith"
              options={STARTING}
              value={fields.startsWith}
              onChange={(startsWith) => change({ startsWith })}
            />
          </div>
        )}
        {!asset && fields.startsWith === "value" ? (
          <>
            {amountField("Current value", "value")}
            <Field label="Valued on" error={problems.valuedOn}>
              {(field) => (
                <DateInput
                  field={field}
                  max={today}
                  value={fields.valuedOn}
                  onChange={(valuedOn) => change({ valuedOn })}
                />
              )}
            </Field>
            <Field label="How you got this value" isWide>
              {(field) => (
                <MethodSelect
                  field={field}
                  method={fields.method}
                  onChange={(method) => change({ method })}
                />
              )}
            </Field>
          </>
        ) : (
          <>
            {amountField("Purchase price", "purchasePrice", !needed.price)}
            <Field label="Purchase date" isOptional={!needed.date} error={problems.purchasedOn}>
              {(field) => (
                <DateInput
                  field={field}
                  max={today}
                  value={fields.purchasedOn}
                  canClear={!needed.date}
                  onChange={(purchasedOn) => change({ purchasedOn })}
                />
              )}
            </Field>
          </>
        )}
        <Field
          label="Linked loan"
          isOptional
          isWide
          hint="Link the mortgage or loan that paid for this asset to see your equity. Loans are managed on the Accounts page."
        >
          {(field) => (
            <LoanSelect
              field={field}
              loanId={fields.loanId}
              onChange={(loanId) => change({ loanId })}
            />
          )}
        </Field>
        <Field label="Notes" isWide isOptional>
          {(field) => (
            <textarea
              {...field}
              className="input"
              rows={2}
              placeholder="Anything worth remembering"
              maxLength={5000}
              value={fields.notes}
              onChange={(e) => change({ notes: e.target.value })}
            />
          )}
        </Field>
      </div>
    </RecordDialog>
  );
}
