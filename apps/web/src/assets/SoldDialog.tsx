import type { Account, Asset } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { type Currency, centsText, parseMoney } from "@moneymap/client/lib/money";
import { useState } from "react";
import { DateInput } from "../ui/DateInput";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";

interface Props {
  asset: Asset;
  // What it was worth.
  worth: number | null;
  loan: Account | undefined;
  home: Currency;
  onSave: (soldOn: string, soldPrice: number) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function SoldDialog({ asset, worth, loan, home, onSave, ...dialog }: Props) {
  const today = todayISO();
  const [text, setText] = useState(worth === null ? "" : centsText(worth));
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
      description="Sold assets drop out of your totals but stay on record."
      size="sm"
      submitLabel="Mark as sold"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        <Field label="Sale price" prefix={home} error={isChecked ? textError : undefined}>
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
        <Field label="Sale date" error={isChecked ? dateError : undefined}>
          {(field) => <DateInput field={field} max={today} value={date} onChange={setDate} />}
        </Field>
        <div className="note-row">
          <Icon name="info" size={16} />
          <span>
            Add the money you got as income, in the account it went to.
            {loan && (
              <>
                {" "}
                If <strong>{loan.name}</strong> was paid off with the sale, add the payment on the
                Transfers page, then disable the loan on the Accounts page.
              </>
            )}
          </span>
        </div>
      </div>
    </Dialog>
  );
}
