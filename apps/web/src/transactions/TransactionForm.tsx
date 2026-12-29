import { listedCategories, listedSubs } from "@moneymap/client/categories/book";
import type { Flow } from "@moneymap/client/data/model";
import { currencySymbol } from "@moneymap/client/lib/money";
import { setType } from "@moneymap/client/transactions/categories";
import {
  fieldsOf,
  problemOf,
  readTransaction,
  type TransactionFields,
  type TransactionProblem,
} from "@moneymap/client/transactions/form";
import { payeesOf, TYPES, usualCategory } from "@moneymap/client/transactions/payees";
import type { TransactionPatch, TransactionRow } from "@moneymap/client/transactions/rows";
import { useId, useState } from "react";
import { ChangeHistory, HistoryButton } from "../history/ChangeHistory";
import { AccountOptions } from "../ui/AccountOptions";
import { ConfirmDelete, DeleteButton } from "../ui/ConfirmDelete";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import type { SheetContext } from "./columns";

interface Props {
  row: TransactionRow;
  context: SheetContext;
  onSave: (patch: TransactionPatch, openLinks: boolean) => string | undefined;
  onRemove: () => void;
  onClose: () => void;
}

export function TransactionForm({ row, context, onSave, onRemove, onClose }: Props) {
  const { book, accounts, getRows, canEdit } = context;
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [problem, setProblem] = useState<TransactionProblem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isShowingHistory, setIsShowingHistory] = useState(false);
  const payeeList = useId();
  const change = (patch: Partial<TransactionFields>) => setFields((now) => ({ ...now, ...patch }));

  const isExpense = fields.type === "expense";
  const category = book.categoryOf(fields.categoryId);
  const subs = category ? listedSubs(book, category, fields.categoryId) : [];
  const account = accounts.find((a) => a.id === fields.accountId);
  const symbol = currencySymbol(account?.currency ?? row.currency);
  const errorOf = (field: TransactionProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function submit(openLinks = false) {
    const fail = (found: TransactionProblem) => {
      setProblem(found);
      focusFirstError();
    };
    const read = readTransaction(fields, row, accounts, openLinks);
    if ("problem" in read) return fail(read.problem);
    const error = onSave(read.patch, openLinks);
    if (error) fail(problemOf(error, fields));
  }

  if (isShowingHistory) {
    return (
      <ChangeHistory
        id={row.id}
        name={row.payee || "No name"}
        onClose={() => setIsShowingHistory(false)}
      />
    );
  }
  if (isDeleting) {
    return (
      <ConfirmDelete
        title="Delete this transaction?"
        onDelete={onRemove}
        onClose={() => setIsDeleting(false)}
      >
        {row.payee || "It"} will be removed for everyone in the household.
        {row.linked > 0 && " Its reimbursement links will be removed too."}
      </ConfirmDelete>
    );
  }

  return (
    <RecordDialog
      title={isNew ? "Add transaction" : canEdit ? "Edit transaction" : "Transaction"}
      size="sm"
      submitLabel={canEdit ? (isNew ? "Add transaction" : "Save") : undefined}
      onSubmit={() => submit()}
      onClose={onClose}
    >
      <div className="form-stack">
        <fieldset className="plain-fieldset form-stack" disabled={!canEdit}>
          <div className="segmented" role="radiogroup" aria-label="Type">
            {(["expense", "income"] satisfies Flow[]).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="type"
                  checked={fields.type === type}
                  onChange={() => change(setType(book, fields, type))}
                />
                <span>{TYPES[type]}</span>
              </label>
            ))}
          </div>
          <Field label="Amount" prefix={symbol} error={errorOf("amount")}>
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={fields.amount}
                onChange={(e) => change({ amount: e.target.value })}
              />
            )}
          </Field>
          <Field label="Paid to / from">
            {(field) => (
              <>
                <input
                  {...field}
                  className="input"
                  list={payeeList}
                  autoComplete="off"
                  maxLength={500}
                  value={fields.payee}
                  onChange={(e) => change({ payee: e.target.value })}
                  onBlur={() => {
                    if (!fields.payee.trim() || fields.payee === row.payee) return;
                    const now = { ...fields, amount: isNew ? null : row.amount };
                    change(usualCategory(getRows(), fields.payee, now));
                  }}
                />
                <datalist id={payeeList}>
                  {payeesOf(getRows()).map(({ payee }) => (
                    <option key={payee} value={payee} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Date" error={errorOf("date")}>
            {(field) => (
              <DateInput field={field} value={fields.date} onChange={(date) => change({ date })} />
            )}
          </Field>
          <Field label="Category">
            {(field) => (
              <select
                {...field}
                className="select"
                value={category?.id ?? ""}
                onChange={(e) => change({ categoryId: e.target.value || null })}
              >
                <option value="">Uncategorized</option>
                {listedCategories(book, fields.type, fields.categoryId).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Subcategory">
            {(field) => (
              <select
                {...field}
                className="select"
                value={book.subOf(fields.categoryId)?.id ?? ""}
                onChange={(e) => change({ categoryId: e.target.value || (category?.id ?? null) })}
              >
                <option value="">{subs.length ? "None" : "—"}</option>
                {subs.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Account" error={errorOf("account")}>
            {(field) => (
              <select
                {...field}
                className="select"
                value={fields.accountId}
                onChange={(e) => change({ accountId: e.target.value })}
              >
                <AccountOptions accounts={accounts} keep={[row.accountId, fields.accountId]} />
              </select>
            )}
          </Field>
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
          {isExpense && (
            <Field
              label="Reimbursable"
              prefix={symbol}
              isOptional
              hint="The part someone will pay you back."
              error={errorOf("reimbursable")}
            >
              {(field) => (
                <input
                  {...field}
                  className="input"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={fields.reimbursable}
                  onChange={(e) => change({ reimbursable: e.target.value })}
                />
              )}
            </Field>
          )}
        </fieldset>
        {!isNew && (
          <div className="form-extra">
            {canEdit && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => submit(true)}
              >
                <Icon name="link" size={14} /> Reimbursements
              </button>
            )}
            <HistoryButton onClick={() => setIsShowingHistory(true)} />
            {canEdit && <DeleteButton onClick={() => setIsDeleting(true)} />}
          </div>
        )}
      </div>
    </RecordDialog>
  );
}
