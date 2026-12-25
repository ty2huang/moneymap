import { METHODS, type Worth } from "@moneymap/client/data/assets";
import type { Asset, AssetValue, ValuationMethod } from "@moneymap/client/data/model";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type Currency, money, parseMoney } from "@moneymap/client/lib/money";
import { type ReactNode, useState } from "react";
import { DateInput } from "../ui/DateInput";
import { type ControlProps, Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

export type NewValue = Pick<AssetValue, "date" | "value" | "method">;

interface Props {
  asset: Asset;
  worth: Worth | null;
  home: Currency;
  onSave: (value: NewValue) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
  // Its history.
  children: ReactNode;
}

export function ValueDialog({ asset, worth, home, onSave, children, ...dialog }: Props) {
  const today = todayISO();
  const [text, setText] = useState("");
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<ValuationMethod>(
    // What it was bought for says nothing of how it's valued now.
    worth && worth.method !== "purchasePrice" ? worth.method : "estimate",
  );
  const [isChecked, setIsChecked] = useState(false);
  const cents = parseMoney(text)?.cents;
  const textError = cents === undefined || cents < 0 ? "Enter what it’s worth." : undefined;
  const dateError = !date || date > today ? "Pick a date that isn’t in the future." : undefined;

  function submit() {
    setIsChecked(true);
    if (textError || dateError || cents === undefined) focusFirstError();
    else onSave({ date, value: cents, method });
  }

  return (
    <Dialog
      title="Update value"
      description={asset.name}
      submitLabel="Save value"
      onSubmit={submit}
      {...dialog}
    >
      {worth && (
        <div className="current-box">
          <div>
            <span className="muted">Current value</span>
            <strong>{money(worth.value, home, { whole: true })}</strong>
          </div>
          <span className="muted">
            {METHODS[worth.method]}
            {worth.date && ` · ${fmtDate(worth.date)}`}
          </span>
        </div>
      )}
      <div className="form-grid">
        <Field label="New value" prefix={home} error={isChecked ? textError : undefined}>
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Field>
        <Field label="Valued on" error={isChecked ? dateError : undefined}>
          {(field) => <DateInput field={field} max={today} value={date} onChange={setDate} />}
        </Field>
        <Field label="Source" isWide>
          {(field) => <MethodSelect field={field} method={method} onChange={setMethod} />}
        </Field>
      </div>
      {children}
    </Dialog>
  );
}

interface MethodProps {
  field: ControlProps;
  method: ValuationMethod;
  onChange: (method: ValuationMethod) => void;
}

export const MethodSelect = ({ field, method, onChange }: MethodProps) => (
  <select
    {...field}
    className="select"
    value={method}
    onChange={(e) => onChange(e.target.value as ValuationMethod)}
  >
    {Object.entries(METHODS).map(([key, label]) => (
      <option key={key} value={key}>
        {label}
      </option>
    ))}
  </select>
);
