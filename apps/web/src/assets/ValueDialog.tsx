import { useState } from "react";
import { METHODS } from "../data/assets";
import type { Asset, AssetValue, ValuationMethod } from "../data/model";
import { todayISO } from "../lib/dates";
import { type Currency, currencySymbol, parseMoney } from "../lib/money";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

export type NewValue = Pick<AssetValue, "date" | "value" | "method">;

interface Props {
  asset: Asset;
  home: Currency;
  onSave: (value: NewValue) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function ValueDialog({ asset, home, onSave, ...dialog }: Props) {
  const today = todayISO();
  const [text, setText] = useState("");
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<ValuationMethod>("estimate");
  const [isChecked, setIsChecked] = useState(false);
  const cents = parseMoney(text)?.cents;
  const textError = cents === undefined || cents < 0 ? "Enter what it’s worth." : undefined;
  const dateError = !date || date > today ? "Choose today or an earlier day." : undefined;

  function submit() {
    setIsChecked(true);
    if (textError || dateError || cents === undefined) focusFirstError();
    else onSave({ date, value: cents, method });
  }

  return (
    <Dialog
      title={`What’s ${asset.name} worth?`}
      size="sm"
      submitLabel="Save"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        <Field
          label="Worth"
          prefix={currencySymbol(home)}
          error={isChecked ? textError : undefined}
        >
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Field>
        <Field label="As of" error={isChecked ? dateError : undefined}>
          {(field) => (
            <input
              {...field}
              className="input"
              type="date"
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
        </Field>
        <Field label="Where it’s from">
          {(field) => (
            <select
              {...field}
              className="select"
              value={method}
              onChange={(e) => setMethod(e.target.value as ValuationMethod)}
            >
              {Object.entries(METHODS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}
