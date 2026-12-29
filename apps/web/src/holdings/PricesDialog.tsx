import type { Edit } from "@moneymap/client/data/model";
import { type Share, shareKey } from "@moneymap/client/data/prices";
import { readPrices, typedPrice } from "@moneymap/client/holdings/prices";
import { todayISO } from "@moneymap/client/lib/dates";
import { currencySymbol } from "@moneymap/client/lib/money";
import { priceText } from "@moneymap/client/lib/shares";
import { useState } from "react";
import { useHousehold } from "../app/household";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";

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
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>({});
  const [isChecked, setIsChecked] = useState(false);
  const [only] = shares.length === 1 ? shares : [];

  const read = readPrices(shares, { date, texts }, records, today);
  const problems = isChecked && "problems" in read ? read.problems : null;

  function submit() {
    setIsChecked(true);
    if ("problems" in read) focusFirstError();
    else onSave(read.edits);
  }

  return (
    <RecordDialog
      title={only ? `Update the price of ${only.symbol}` : "Update prices"}
      {...(!only && {
        description: "Leave out any that haven’t changed. They keep their latest price.",
      })}
      size="sm"
      submitLabel="Save"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        <Field
          label="Price at the end of"
          error={problems?.date}
          hint="Used for your balances from this day on, until there’s a newer price."
        >
          {(field) => <DateInput field={field} max={today} value={date} onChange={setDate} />}
        </Field>
        {shares.map((share) => (
          <Field
            key={shareKey(share)}
            label={share.exchange ? `${share.symbol} on ${share.exchange}` : share.symbol}
            prefix={currencySymbol(share.currency)}
            error={problems?.prices[shareKey(share)]}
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
                value={typedPrice(share, { date, texts }, records)}
                onChange={(e) => setTexts((was) => ({ ...was, [shareKey(share)]: e.target.value }))}
              />
            )}
          </Field>
        ))}
      </div>
    </RecordDialog>
  );
}
