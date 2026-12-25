import type { Account } from "@moneymap/client/data/model";
import { centsText, currencySymbol, parseMoney } from "@moneymap/client/lib/money";
import { useState } from "react";
import { ChangeHistory, HistoryButton } from "../history/ChangeHistory";
import { AccountOptions } from "../ui/AccountOptions";
import { ConfirmDelete, DeleteButton } from "../ui/ConfirmDelete";
import { DateInput } from "../ui/DateInput";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { ELSEWHERE, type SheetContext } from "./columns";
import {
  costOf,
  isExchange,
  receivedIn,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "./rows";

interface Props {
  row: TransferRow;
  context: SheetContext;
  // Returns what's wrong with it.
  onSave: (patch: TransferPatch) => string | undefined;
  onRemove: () => void;
  onClose: () => void;
}

type Problem = { field: "sent" | "received" | "date" | "to" | "receivedOn"; message: string };

export function TransferForm({ row, context, onSave, onRemove, onClose }: Props) {
  const { accounts, home, canEdit } = context;
  const isNew = Boolean(row.isNew);
  const [sent, setSent] = useState(row.sent === null ? "" : centsText(row.sent));
  const [received, setReceived] = useState(row.received === null ? "" : centsText(row.received));
  const [fields, setFields] = useState({
    date: row.date,
    receivedOn: row.receivedOn,
    fromId: row.fromId,
    toId: row.toId,
    description: row.description,
  });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isShowingHistory, setIsShowingHistory] = useState(false);
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));

  const find = (id: string | null): Account | null => accounts.find((a) => a.id === id) ?? null;
  const sides = { from: find(fields.fromId), to: find(fields.toId) };
  const now = {
    ...row,
    ...sides,
    sent: parseMoney(sent)?.cents ?? null,
    received: received.trim() ? (parseMoney(received)?.cents ?? null) : null,
  };
  const cost = costOf(now);
  const toLoan = costOf({ ...now, sent: 0, received: 0 })?.what === "interest";
  const errorOf = (field: Problem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function submit() {
    const fail = (field: Problem["field"], message: string) => {
      setProblem({ field, message });
      focusFirstError();
    };
    if (!now.sent) return fail("sent", "Enter an amount.");
    if (received.trim() && now.received === null) {
      return fail("received", "Enter an amount, or leave it empty.");
    }
    if (!fields.date) return fail("date", "Choose a date.");
    if (!fields.receivedOn || fields.receivedOn < fields.date) {
      return fail("receivedOn", "Choose the day it was sent, or a later one.");
    }
    const error = onSave({
      ...fields,
      description: fields.description.trim(),
      sent: Math.abs(now.sent),
      received: now.received === null ? null : Math.abs(now.received),
    });
    if (error) fail(/arrive/.test(error) ? "received" : "to", error);
  }

  if (isShowingHistory) {
    return (
      <ChangeHistory
        id={row.id}
        name={`To ${row.to?.name ?? ELSEWHERE}`}
        onClose={() => setIsShowingHistory(false)}
      />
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
  const receivedHint = isExchange(sides)
    ? "Leave this empty to estimate it from the exchange rate."
    : cost && cost.cents > 0
      ? `The other ${currencySymbol(sentIn(sides, home))}${centsText(cost.cents)} is ${cost.what === "fee" ? "a fee" : "interest"}.`
      : toLoan
        ? "The part that lowers what you owe. The rest is interest."
        : "Leave this empty if all of it arrived.";

  return (
    <Dialog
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
                value={sent}
                onChange={(e) => setSent(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={toLoan ? "Principal paid" : "Amount received"}
            prefix={currencySymbol(receivedIn(sides, home))}
            isOptional
            hint={receivedHint}
            error={errorOf("received")}
          >
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                autoComplete="off"
                placeholder={isExchange(sides) ? "" : sent}
                value={received}
                onChange={(e) => setReceived(e.target.value)}
              />
            )}
          </Field>
          <div className="form-pair">
            <Field label="Sent on" error={errorOf("date")}>
              {(field) => (
                <DateInput
                  field={field}
                  value={fields.date}
                  onChange={(date) => {
                    const isSameDay = fields.receivedOn === fields.date;
                    change({ date, ...(isSameDay && { receivedOn: date }) });
                  }}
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
    </Dialog>
  );
}
