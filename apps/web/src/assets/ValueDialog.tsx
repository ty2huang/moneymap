import {
  blankValue,
  type NewValue,
  readValue,
  type ValueFields,
} from "@moneymap/client/assets/form";
import { CHOSEN_METHODS, METHODS, type Worth } from "@moneymap/client/data/assets";
import type { Asset, ValuationMethod } from "@moneymap/client/data/model";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { type ReactNode, useState } from "react";
import { DateInput } from "../ui/DateInput";
import { type ControlProps, Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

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
  const [fields, setFields] = useState(() => blankValue(today, worth?.method));
  const change = (patch: Partial<ValueFields>) => setFields((now) => ({ ...now, ...patch }));
  const [isChecked, setIsChecked] = useState(false);
  const read = readValue(fields, today);
  const problems = isChecked && "problems" in read ? read.problems : null;

  function submit() {
    setIsChecked(true);
    if ("problems" in read) focusFirstError();
    else onSave(read.now);
  }

  return (
    <RecordDialog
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
            <strong>{money(worth.value, home)}</strong>
          </div>
          <span className="muted">
            {METHODS[worth.method]}
            {worth.date && ` · ${fmtDate(worth.date)}`}
          </span>
        </div>
      )}
      <div className="form-grid">
        <Field label="New value" prefix={home} error={problems?.value}>
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={fields.value}
              onChange={(e) => change({ value: e.target.value })}
            />
          )}
        </Field>
        <Field label="Valued on" error={problems?.valuedOn}>
          {(field) => (
            <DateInput
              field={field}
              max={today}
              value={fields.valuedOn}
              onChange={(valuedOn) => change({ valuedOn })}
            />
          )}
        </Field>
        <Field label="Source" isWide>
          {(field) => (
            <MethodSelect
              field={field}
              method={fields.method}
              onChange={(method) => change({ method })}
            />
          )}
        </Field>
      </div>
      {children}
    </RecordDialog>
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
    {CHOSEN_METHODS.map((key) => (
      <option key={key} value={key}>
        {METHODS[key]}
      </option>
    ))}
  </select>
);
