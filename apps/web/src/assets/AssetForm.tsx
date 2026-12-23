import { useState } from "react";
import { useHousehold, useHouseholdState } from "../app/household";
import { groupOf } from "../data/accounts";
import { ASSET_TYPES } from "../data/assets";
import type { Asset, AssetType } from "../data/model";
import { fmtDate, todayISO } from "../lib/dates";
import { type Currency, centsText, currencySymbol, parseMoney } from "../lib/money";
import { AccountOptions } from "../ui/AccountOptions";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import type { NewValue } from "./ValueDialog";

export type AssetValues = Omit<Asset, "id" | "soldOn" | "soldPrice">;

interface Props {
  // Null to add one.
  asset: Asset | null;
  home: Currency;
  onSave: (values: AssetValues, now: NewValue | null) => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

type Problems = Partial<Record<"name" | "purchasedOn" | "purchasePrice" | "value", string>>;

const optionalCents = (text: string) =>
  text.trim() ? (parseMoney(text)?.cents ?? Number.NaN) : null;
const isWrong = (cents: number | null) => cents !== null && !(cents >= 0);

export function AssetForm({ asset, home, onSave, ...dialog }: Props) {
  const { people } = useHousehold();
  const accounts = useHouseholdState((s) => s.records.account);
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
  });
  const [problems, setProblems] = useState<Problems>({});
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));
  const loans = [...accounts.values()].filter((a) => groupOf(a) === "loan");
  const owners = people.filter((p) => !p.hasLeft || p.userId === asset?.ownerId);
  const isFormerOwner = fields.ownerId && !owners.some((p) => p.userId === fields.ownerId);

  function submit() {
    const found: Problems = {};
    const name = fields.name.trim();
    const purchasePrice = optionalCents(fields.purchasePrice);
    const value = optionalCents(fields.value);
    if (!name) found.name = "Give this asset a name.";
    if (fields.purchasedOn > today && fields.purchasedOn !== asset?.purchasedOn) {
      found.purchasedOn = "The date can’t be in the future.";
    } else if (asset?.soldOn && fields.purchasedOn > asset.soldOn) {
      found.purchasedOn = `It was sold on ${fmtDate(asset.soldOn)}, so it was bought by then.`;
    }
    if (isWrong(purchasePrice)) found.purchasePrice = "Enter an amount, or leave it empty.";
    if (isWrong(value)) found.value = "Enter an amount, or leave it empty.";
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
      value === null ? null : { date: today, value, method: "estimate" },
    );
  }

  const amountField = (label: string, key: "purchasePrice" | "value", hint?: string) => (
    <Field
      label={label}
      prefix={currencySymbol(home)}
      isOptional
      error={problems[key]}
      {...(hint && { hint })}
    >
      {(field) => (
        <input
          {...field}
          className="input"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={fields[key]}
          onChange={(e) => change({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <Dialog
      title={asset ? "Edit asset" : "Add an asset"}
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
              placeholder="e.g. Our house"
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
        <Field
          label="Bought on"
          isOptional
          error={problems.purchasedOn}
          hint="Counts in your net worth from this day on."
        >
          {(field) => (
            <input
              {...field}
              className="input"
              type="date"
              max={today}
              value={fields.purchasedOn}
              onChange={(e) => change({ purchasedOn: e.target.value })}
            />
          )}
        </Field>
        {amountField("Bought for", "purchasePrice")}
        {!asset && amountField("Worth now", "value", "You can update this whenever it changes.")}
        <Field label="Mortgage or loan on it" isOptional>
          {(field) => (
            <select
              {...field}
              className="select"
              value={fields.loanId}
              onChange={(e) => change({ loanId: e.target.value })}
            >
              <option value="">None</option>
              <AccountOptions accounts={loans} keep={[fields.loanId]} />
            </select>
          )}
        </Field>
        <Field label="Notes" isWide isOptional>
          {(field) => (
            <textarea
              {...field}
              className="input"
              rows={2}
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
