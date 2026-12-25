import { ASSET_TYPES, worthOf } from "@moneymap/client/data/assets";
import type { Asset, AssetType, ValuationMethod } from "@moneymap/client/data/model";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type Currency, centsText, money, parseMoney } from "@moneymap/client/lib/money";
import { useState } from "react";
import { useHousehold, useHouseholdState } from "../app/household";
import { DateInput } from "../ui/DateInput";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { LoanSelect } from "./loan";
import { MethodSelect, type NewValue } from "./ValueDialog";

export type AssetValues = Omit<Asset, "id" | "soldOn" | "soldPrice">;

interface Props {
  // Null to add one.
  asset: Asset | null;
  home: Currency;
  onSave: (values: AssetValues, now: NewValue | null) => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

type Problems = Partial<
  Record<"name" | "purchasedOn" | "purchasePrice" | "value" | "valuedOn", string>
>;

const optionalCents = (text: string) =>
  text.trim() ? (parseMoney(text)?.cents ?? Number.NaN) : null;
const isWrong = (cents: number | null) => cents !== null && !(cents >= 0);

export function AssetForm({ asset, home, onSave, ...dialog }: Props) {
  const { people } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const worth = asset && worthOf(asset, records);
  const today = todayISO();
  const [fields, setFields] = useState({
    name: asset?.name ?? "",
    type: asset?.type ?? ("realEstate" as AssetType),
    ownerId: asset?.ownerId ?? "",
    purchasedOn: asset?.purchasedOn ?? "",
    purchasePrice: asset?.purchasePrice == null ? "" : centsText(asset.purchasePrice),
    loanId: asset?.loanId ?? "",
    notes: asset?.notes ?? "",
    value: "",
    valuedOn: today,
    method: "estimate" as ValuationMethod,
  });
  const [problems, setProblems] = useState<Problems>({});
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));
  const owners = people.filter((p) => !p.hasLeft || p.userId === asset?.ownerId);
  const isFormerOwner = fields.ownerId && !owners.some((p) => p.userId === fields.ownerId);

  function submit() {
    const found: Problems = {};
    const name = fields.name.trim();
    const purchasePrice = optionalCents(fields.purchasePrice);
    const value = asset ? null : (parseMoney(fields.value)?.cents ?? Number.NaN);
    if (!name) found.name = "Give this asset a name.";
    if (fields.purchasedOn > today && fields.purchasedOn !== asset?.purchasedOn) {
      found.purchasedOn = "The date can’t be in the future.";
    } else if (asset?.soldOn && fields.purchasedOn > asset.soldOn) {
      found.purchasedOn = `It was sold on ${fmtDate(asset.soldOn)}, so it was bought by then.`;
    }
    if (isWrong(purchasePrice)) found.purchasePrice = "Enter an amount, or leave it empty.";
    if (isWrong(value)) found.value = "Enter what it’s worth today.";
    if (!asset && (!fields.valuedOn || fields.valuedOn > today)) {
      found.valuedOn = "Pick a date that isn’t in the future.";
    }
    setProblems(found);
    if (Object.keys(found).length) {
      focusFirstError();
      return;
    }
    onSave(
      {
        name,
        type: fields.type,
        ownerId: fields.ownerId || null,
        purchasedOn: fields.purchasedOn || null,
        purchasePrice,
        loanId: fields.loanId || null,
        notes: fields.notes.trim(),
      },
      value === null ? null : { date: fields.valuedOn, value, method: fields.method },
    );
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
    <Dialog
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
                  Value is <strong>{money(worth.value, home, { whole: true })}</strong>
                  {worth.date && ` as of ${fmtDate(worth.date)}`}.
                </>
              ) : (
                "It has no value yet."
              )}{" "}
              Use <strong>Update value</strong> to record a new valuation and keep the history.
            </span>
          </div>
        ) : (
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
        )}
        {amountField("Purchase price", "purchasePrice", true)}
        <Field
          label="Purchase date"
          isOptional
          error={problems.purchasedOn}
          hint="It counts in your net worth from this day on."
        >
          {(field) => (
            <DateInput
              field={field}
              max={today}
              value={fields.purchasedOn}
              canClear
              onChange={(purchasedOn) => change({ purchasedOn })}
            />
          )}
        </Field>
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
    </Dialog>
  );
}
