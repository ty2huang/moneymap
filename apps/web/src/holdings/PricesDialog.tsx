import { useState } from "react";
import { useHousehold } from "../app/household";
import type { Edit } from "../data/model";
import { priceEdit, pricesOf, type Share, shareKey } from "../data/prices";
import { todayISO } from "../lib/dates";
import { currencySymbol } from "../lib/money";
import { e8Text, parseE8, priceText } from "../lib/shares";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";

export interface PricedShare extends Share {
  price: number | null;
}

interface Props {
  shares: PricedShare[];
  onSave: (edits: Edit[]) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function PricesDialog({ shares, onSave, ...dialog }: Props) {
  const { client } = useHousehold();
  const { records } = client.store.getState();
  const today = todayISO();
  const [date, setDate] = useState(today);
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const [isChecked, setIsChecked] = useState(false);
  const [only] = shares.length === 1 ? shares : [];

  const savedOn = (share: Share) => pricesOf(share, records).find((p) => p.date === date);
  function textOf(share: Share) {
    const saved = savedOn(share);
    return typed[shareKey(share)] ?? (saved ? e8Text(saved.price, 2) : "");
  }
  function errorOf(share: Share) {
    const text = textOf(share).trim();
    if (!text) return only ? "Enter a price." : undefined;
    const price = parseE8(text);
    return price?.size && !price.isNegative ? undefined : "Enter a price above 0.";
  }
  const dateError = !date || date > today ? "Choose today or an earlier day." : undefined;

  function submit() {
    setIsChecked(true);
    if (dateError || shares.some(errorOf)) {
      focusFirstError();
      return;
    }
    onSave(
      shares.flatMap((share) => {
        const price = parseE8(textOf(share).trim());
        return (price && priceEdit(share, date, price.size, records)) ?? [];
      }),
    );
  }

  return (
    <Dialog
      title={only ? `Update the price of ${only.symbol}` : "Update prices"}
      size="sm"
      submitLabel="Save"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        {!only && (
          <p className="confirm-text">
            Leave out any that haven’t changed. They keep their latest price.
          </p>
        )}
        <Field
          label="Price at the end of"
          error={isChecked ? dateError : undefined}
          hint="Used for your balances from this day on, until there’s a newer price."
        >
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
        {shares.map((share) => (
          <Field
            key={shareKey(share)}
            label={share.exchange ? `${share.symbol} on ${share.exchange}` : share.symbol}
            prefix={currencySymbol(share.currency)}
            error={isChecked ? errorOf(share) : undefined}
          >
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                autoComplete="off"
                placeholder={
                  share.price === null
                    ? "0.00"
                    : `${priceText(share.price, share.currency).replace(/^\D+/, "")} now`
                }
                value={textOf(share)}
                onChange={(e) => setTyped((was) => ({ ...was, [shareKey(share)]: e.target.value }))}
              />
            )}
          </Field>
        ))}
      </div>
    </Dialog>
  );
}
