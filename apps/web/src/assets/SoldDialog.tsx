import { useState } from "react";
import type { Asset } from "../data/model";
import { todayISO } from "../lib/dates";
import { type Currency, currencySymbol, parseMoney } from "../lib/money";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

interface Props {
  asset: Asset;
  home: Currency;
  onSave: (soldOn: string, soldPrice: number) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function SoldDialog({ asset, home, onSave, ...dialog }: Props) {
  const today = todayISO();
  const [text, setText] = useState("");
  const [date, setDate] = useState(today);
  const [isChecked, setIsChecked] = useState(false);
  const cents = parseMoney(text)?.cents;
  const textError = cents === undefined || cents < 0 ? "Enter what you sold it for." : undefined;
  const isTooEarly = asset.purchasedOn !== null && date < asset.purchasedOn;
  const dateError =
    !date || date > today
      ? "Choose today or an earlier day."
      : isTooEarly
        ? "That’s before you bought it."
        : undefined;

  function submit() {
    setIsChecked(true);
    if (textError || dateError || cents === undefined) focusFirstError();
    else onSave(date, cents);
  }

  return (
    <Dialog
      title={`Mark ${asset.name} as sold`}
      size="sm"
      submitLabel="Mark as sold"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        <p className="confirm-text">
          It stays in your past net worth, and stops counting from this day on. Add the money you
          got as income, or as a transfer, in the account it went to.
        </p>
        <Field
          label="Sold for"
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
        <Field label="Sold on" error={isChecked ? dateError : undefined}>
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
      </div>
    </Dialog>
  );
}
