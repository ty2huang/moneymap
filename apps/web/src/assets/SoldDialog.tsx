import { readSale, type SaleFields } from "@moneymap/client/assets/form";
import type { Account, Asset } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { type Currency, centsText } from "@moneymap/client/lib/money";
import { useState } from "react";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";

interface Props {
  asset: Asset;
  // What it was worth.
  worth: number | null;
  loan: Account | undefined;
  home: Currency;
  onSave: (sale: Pick<Asset, "soldOn" | "soldPrice">) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function SoldDialog({ asset, worth, loan, home, onSave, ...dialog }: Props) {
  const today = todayISO();
  const [fields, setFields] = useState<SaleFields>({
    price: worth === null ? "" : centsText(worth),
    soldOn: today,
  });
  const [isChecked, setIsChecked] = useState(false);
  const read = readSale(fields, asset, today);
  const problems = isChecked && "problems" in read ? read.problems : null;

  function submit() {
    setIsChecked(true);
    if ("problems" in read) focusFirstError();
    else onSave(read.sale);
  }

  return (
    <RecordDialog
      title={`Mark ${asset.name} as sold`}
      description="Sold assets drop out of your totals but stay on record."
      size="sm"
      submitLabel="Mark as sold"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        <Field label="Sale price" prefix={home} error={problems?.price}>
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={fields.price}
              onChange={(e) => setFields({ ...fields, price: e.target.value })}
            />
          )}
        </Field>
        <Field label="Sale date" error={problems?.soldOn}>
          {(field) => (
            <DateInput
              field={field}
              max={today}
              value={fields.soldOn}
              onChange={(soldOn) => setFields({ ...fields, soldOn })}
            />
          )}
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
    </RecordDialog>
  );
}
