/* Income and expenses. Money moved between the household's own accounts is in Transfers, which is still to come. */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { saveEdits, useHousehold, useHouseholdState } from "../app/household";
import type { Edit } from "../data/model";
import { type Currency, centsText, money } from "../lib/money";
import { Need } from "../sheet/cells";
import { SheetPage, sumText } from "../sheet/SheetPage";
import type { Change } from "../sheet/types";
import { Icon, iconNamed } from "../ui/Icon";
import { toast } from "../ui/toast";
import { makeBook } from "./categories";
import { Amount, type SheetContext, transactionColumns } from "./columns";
import { LinkPill } from "./LinkPill";
import { linkOptions, planLinks } from "./links";
import { ReimbursementsDialog } from "./ReimbursementsDialog";
import {
  makeRowBuilder,
  NEW_ROW,
  signedCents,
  type TransactionPatch,
  type TransactionRow,
} from "./rows";
import { planEdit } from "./rules";
import { TransactionForm } from "./TransactionForm";

type Changes = Change<TransactionRow, TransactionPatch>[];

export function TransactionsPage() {
  const { client, me } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const [linking, setLinking] = useState<string | null>(null);

  const [build] = useState(makeRowBuilder);
  const { transaction, reimbursement, account } = records;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what the rows are made from
  const rows = useMemo(() => build(records), [build, transaction, reimbursement, account]);
  const latest = useRef(rows);
  useLayoutEffect(() => {
    latest.current = rows;
  }, [rows]);

  const settings = [...records.householdSettings.values()][0];
  const home: Currency = settings?.currency ?? "CAD";
  const categorySort = records.memberSettings.get(me.userId)?.categorySort ?? "default";
  const context = useMemo((): SheetContext => {
    const accounts = [...account.values()].sort((a, b) => a.name.localeCompare(b.name));
    return {
      book: makeBook(records.category, categorySort),
      accounts,
      accountName: (id) => account.get(id)?.name ?? "",
      getRows: () => latest.current,
      canEdit,
      openLinks: setLinking,
    };
  }, [records.category, categorySort, account, canEdit]);
  const { book, accounts, accountName } = context;
  const columns = useMemo(() => transactionColumns(context), [context]);
  const accountIds = useMemo(
    () => accounts.filter((a) => !a.disabled).map((a) => a.id),
    [accounts],
  );
  const makeBlank = useCallback(
    (date: string, accountId: string): TransactionRow => ({
      id: NEW_ROW,
      isNew: true,
      date,
      type: "expense",
      accountId,
      amount: null,
      payee: "",
      categoryId: null,
      description: "",
      reimbursable: 0,
      currency: account.get(accountId)?.currency ?? "CAD",
      linked: 0,
      owed: 0,
    }),
    [account],
  );

  function onEdit(changes: Changes) {
    const edits: Edit[] = [];
    const added: string[] = [];
    const errors: string[] = [];
    for (const { row, patch } of changes) {
      const plan = planEdit(row.isNew ? null : row.id, row, patch, records);
      if ("error" in plan) errors.push(plan.error);
      else if (plan.edit) {
        edits.push(plan.edit);
        if (row.isNew) added.push(plan.id);
      }
    }
    void saveEdits(client, edits);
    return { added, errors };
  }

  function saveLinks(row: TransactionRow, picked: ReadonlyMap<string, number>) {
    setLinking(null);
    const edits = planLinks(row, picked, records);
    if (!edits.length) return;
    const total = [...picked.values()].reduce((sum, cents) => sum + cents, 0);
    void saveEdits(client, edits, { allOrNothing: true }).then((isSaved) => {
      if (!isSaved) return;
      toast(
        total ? (
          <>
            Linked <strong>{money(total, row.currency)}</strong>
          </>
        ) : (
          "Links removed"
        ),
      );
    });
  }

  const pillOf = (row: TransactionRow) => (
    <LinkPill row={row} book={book} canEdit={canEdit} isOnPhone onOpen={setLinking} />
  );
  const linkingRow = linking && rows.find((row) => row.id === linking);
  return (
    <>
      <SheetPage<TransactionRow, TransactionPatch>
        title="Transactions"
        subtitle="Your household’s income and expenses."
        noun="transaction"
        columns={columns}
        rows={rows}
        canEdit={canEdit}
        startFrom={
          settings && !settings.startSkips.includes("transactions") ? settings.startFrom : null
        }
        accountIds={accountIds}
        accountColumn="account"
        accountOf={accountIdOf}
        makeBlank={makeBlank}
        searchIn={(row) => [
          row.payee,
          row.description,
          accountName(row.accountId),
          book.pathOf(row.categoryId),
          ...(row.amount === null
            ? []
            : [money(signedCents(row) ?? 0, row.currency), centsText(row.amount)]),
        ]}
        onEdit={onEdit}
        onRemove={(removed) => {
          void saveEdits(
            client,
            removed.map(({ id }): Edit => ({ op: "delete", kind: "transaction", id })),
          );
        }}
        copyOf={({ date, type, accountId, amount, payee, categoryId, description }) => ({
          date,
          type,
          accountId,
          amount,
          payee,
          categoryId,
          description,
        })}
        totals={(shown) => {
          const sum = (cents: (row: TransactionRow) => number) =>
            sumText(
              shown.map((row) => ({ cents: cents(row), currency: row.currency })),
              home,
            );
          return [
            ["Income", sum((row) => (row.type === "income" ? (row.amount ?? 0) : 0))],
            ["Expenses", sum((row) => (row.type === "expense" ? (row.amount ?? 0) : 0))],
            ["Owed back", sum((row) => row.owed)],
          ];
        }}
        rowMenu={(row) =>
          row.amount
            ? [
                {
                  label:
                    row.type === "expense" ? "Link reimbursements" : "Link to what it pays back",
                  icon: "link",
                  onAction: () => setLinking(row.id),
                },
              ]
            : []
        }
        /* Income has no reimbursable part of its own: its cell shows what it pays back. */
        onOpen={(row, key, typed) => {
          const isIncome = row.type === "income" && Boolean(row.amount);
          if (key !== "reimbursable" || !isIncome || !(canEdit || row.linked)) return false;
          if (typed === undefined) setLinking(row.id);
          else {
            toast(
              "Only expenses can be reimbursable. Press Enter to link this income to what it pays back.",
              "info",
            );
          }
          return true;
        }}
        itemOf={(row) => {
          const category = book.categoryOf(row.categoryId);
          const name = book.get(row.categoryId)?.name ?? "Uncategorized";
          return {
            icon: category ? iconNamed(category.icon) : "tag",
            title: row.payee || "No name",
            detail: [name, accountName(row.accountId)].join(" · "),
            amount: row.amount === null ? <Need text="No amount" /> : <Amount row={row} />,
            extra: pillOf(row),
          };
        }}
        renderForm={({ row, onSaved, onRemove, onClose }) => (
          <TransactionForm
            key={row.id}
            row={row}
            context={context}
            onRemove={onRemove}
            onClose={onClose}
            onSave={(patch, openLinks) => {
              const plan = planEdit(row.isNew ? null : row.id, row, patch, records);
              if ("error" in plan) return plan.error;
              if (plan.edit) void saveEdits(client, [plan.edit]);
              if (openLinks) {
                onClose();
                setLinking(plan.id);
              } else onSaved(plan.id, row.isNew ? "Transaction added" : "Transaction saved");
              return undefined;
            }}
          />
        )}
        notReady={
          <div className="card empty">
            <div className="empty-icon">
              <Icon name="wallet" size={22} />
            </div>
            <h2>Add an account first</h2>
            <p>
              Every transaction belongs to an account, such as a chequing account or a credit card.
            </p>
          </div>
        }
      />
      {linkingRow && linkingRow.amount !== null && linkingRow.amount > 0 && (
        <ReimbursementsDialog
          key={linkingRow.id}
          row={linkingRow}
          options={linkOptions(linkingRow, rows, reimbursement)}
          canEdit={canEdit}
          accountName={accountName}
          categoryOf={(row) => book.categoryOf(row.categoryId)?.id}
          onSave={(picked) => saveLinks(linkingRow, picked)}
          onClose={() => setLinking(null)}
        />
      )}
    </>
  );
}

const accountIdOf = (row: TransactionRow) => row.accountId;
