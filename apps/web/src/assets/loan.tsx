import { groupOf } from "@moneymap/client/data/accounts";
import type { Asset } from "@moneymap/client/data/model";
import { useState } from "react";
import { useHouseholdState } from "../app/household";
import { AccountOptions } from "../ui/AccountOptions";
import { type ControlProps, Dialog, Field, RecordDialog } from "../ui/Dialog";

interface SelectProps {
  field: ControlProps;
  // Empty for none.
  loanId: string;
  onChange: (loanId: string) => void;
}

export function LoanSelect({ field, loanId, onChange }: SelectProps) {
  const accounts = useHouseholdState((s) => s.records.account);
  const loans = [...accounts.values()].filter((a) => groupOf(a) === "loan");
  return (
    <select {...field} className="select" value={loanId} onChange={(e) => onChange(e.target.value)}>
      <option value="">None</option>
      <AccountOptions accounts={loans} keep={[loanId]} />
    </select>
  );
}

interface DialogProps {
  asset: Asset;
  onSave: (loanId: string | null) => void;
  onAddLoan: () => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function LoanDialog({ asset, onSave, onAddLoan, onClose, returnFocus }: DialogProps) {
  const [loanId, setLoanId] = useState(asset.loanId ?? "");
  const hasLoans = useHouseholdState((s) =>
    [...s.records.account.values()].some((a) => groupOf(a) === "loan" && !a.disabledOn),
  );
  const LoanAction = hasLoans ? RecordDialog : Dialog;
  return (
    <LoanAction
      title="Link a loan"
      description={asset.name}
      size="sm"
      submitLabel={hasLoans ? "Link loan" : "Go to Accounts"}
      onSubmit={() => (hasLoans ? onSave(loanId || null) : onAddLoan())}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      {hasLoans ? (
        <Field
          label="Mortgage or loan"
          hint="Equity is the asset’s value minus what’s still owed on this loan."
        >
          {(field) => <LoanSelect field={field} loanId={loanId} onChange={setLoanId} />}
        </Field>
      ) : (
        <p className="confirm-text">
          There are no active loans in this household yet. Add a mortgage or loan on the Accounts
          page first.
        </p>
      )}
    </LoanAction>
  );
}
