import { currencySymbol } from "@moneymap/client/lib/money";
import {
  fieldsOf,
  problemOf,
  readTransfer,
  receivingOf,
  type TransferFields,
  type TransferProblem,
  titleOf,
  withDate,
} from "@moneymap/client/transfers/form";
import {
  ELSEWHERE,
  isExchange,
  receivedIn,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { useState } from "react";
import { ChangeHistory, HistoryButton } from "../history/ChangeHistory";
import { AccountOptions } from "../ui/AccountOptions";
import { ConfirmDelete, DeleteButton } from "../ui/ConfirmDelete";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import type { SheetContext } from "./columns";

interface Props {
  row: TransferRow;
  context: SheetContext;
  // Returns what's wrong with it.
  onSave: (patch: TransferPatch) => string | undefined;
  onRemove: () => void;
  onClose: () => void;
}

export function TransferForm({ row, context, onSave, onRemove, onClose }: Props) {
  const { accounts, home, canEdit } = context;
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [problem, setProblem] = useState<TransferProblem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isShowingHistory, setIsShowingHistory] = useState(false);
  const change = (patch: Partial<TransferFields>) => setFields((now) => ({ ...now, ...patch }));

  const { sides, label, hint } = receivingOf(fields, row, accounts, home);
  const errorOf = (field: TransferProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function submit() {
    const fail = (found: TransferProblem) => {
      setProblem(found);
      focusFirstError();
    };
    const read = readTransfer(fields);
    if ("problem" in read) return fail(read.problem);
    const error = onSave(read.patch);
    if (error) fail(problemOf(error));
  }

  if (isShowingHistory) {
    return (
      <ChangeHistory id={row.id} name={titleOf(row)} onClose={() => setIsShowingHistory(false)} />
    );
  }
  if (isDeleting) {
    return (
      <ConfirmDelete
        title="Delete this transfer?"
        onDelete={onRemove}
        onClose={() => setIsDeleting(false)}
      >
        It will be removed for everyone in the household, and both balances will change back.
      </ConfirmDelete>
    );
  }

  const accountField = (label: string, side: "fromId" | "toId", error?: string) => (
    <Field label={label} error={error}>
      {(field) => (
        <select
          {...field}
          className="select"
          value={fields[side] ?? ""}
          onChange={(e) => change({ [side]: e.target.value || null })}
        >
          <option value="">{ELSEWHERE} (not in MoneyMap)</option>
          <AccountOptions accounts={accounts} keep={[row[side], fields[side]]} />
        </select>
      )}
    </Field>
  );
  return (
    <RecordDialog
      title={isNew ? "Add transfer" : canEdit ? "Edit transfer" : "Transfer"}
      size="sm"
      submitLabel={canEdit ? (isNew ? "Add transfer" : "Save") : undefined}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="form-stack">
        <fieldset className="plain-fieldset form-stack" disabled={!canEdit}>
          {accountField("From", "fromId")}
          {accountField("To", "toId", errorOf("to"))}
          <Field
            label="Amount sent"
            prefix={currencySymbol(sentIn(sides, home))}
            error={errorOf("sent")}
          >
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={fields.sent}
                onChange={(e) => change({ sent: e.target.value })}
              />
            )}
          </Field>
          <Field
            label={label}
            prefix={currencySymbol(receivedIn(sides, home))}
            isOptional
            hint={hint}
            error={errorOf("received")}
          >
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                autoComplete="off"
                placeholder={isExchange(sides) ? "" : fields.sent}
                value={fields.received}
                onChange={(e) => change({ received: e.target.value })}
              />
            )}
          </Field>
          <div className="form-pair">
            <Field label="Sent on" error={errorOf("date")}>
              {(field) => (
                <DateInput
                  field={field}
                  value={fields.date}
                  onChange={(date) => change(withDate(fields, date))}
                />
              )}
            </Field>
            <Field label="Received on" error={errorOf("receivedOn")}>
              {(field) => (
                <DateInput
                  field={field}
                  value={fields.receivedOn}
                  onChange={(receivedOn) => change({ receivedOn })}
                />
              )}
            </Field>
          </div>
          <Field label="Description" isOptional>
            {(field) => (
              <input
                {...field}
                className="input"
                autoComplete="off"
                maxLength={5000}
                value={fields.description}
                onChange={(e) => change({ description: e.target.value })}
              />
            )}
          </Field>
        </fieldset>
        {!isNew && (
          <div className="form-extra">
            <HistoryButton onClick={() => setIsShowingHistory(true)} />
            {canEdit && <DeleteButton onClick={() => setIsDeleting(true)} />}
          </div>
        )}
      </div>
    </RecordDialog>
  );
}
