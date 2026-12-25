import { money, sumText } from "@moneymap/client/lib/money";
import { iconNamed } from "@moneymap/client/look/icons";
import { type LinkChange, linkOptions, planLinks } from "@moneymap/client/transactions/links";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { useState, useSyncExternalStore } from "react";
import { saveEdits, useHousehold } from "../app/household";
import { Need } from "../sheet/cells";
import { SheetModel } from "../sheet/SheetModel";
import { SheetPage } from "../sheet/SheetPage";
import type { Filters } from "../sheet/types";
import { toast } from "../ui/toast";
import { Amount } from "./columns";
import { LinkPill } from "./LinkPill";
import { ReimbursementsDialog } from "./ReimbursementsDialog";
import { transactionSource } from "./source";
import { TransactionForm } from "./TransactionForm";

export function TransactionsPage({ filters }: { filters: Filters | undefined }) {
  const household = useHousehold();
  const [linking, setLinking] = useState<string | null>(null);
  const [source] = useState(() => transactionSource(household, setLinking));
  const [model] = useState(() => new SheetModel(source, filters));
  const { rows, context, canEdit, home, reimbursement } = useSyncExternalStore(
    source.subscribe,
    source.read,
  );
  const { book, accountName } = context;

  async function saveLinks(row: TransactionRow, changes: LinkChange[]) {
    setLinking(null);
    const { client } = household;
    const edits = planLinks(row, changes, client.store.getState().records.reimbursement);
    if (!edits.length || !(await saveEdits(client, edits, { allOrNothing: true }))) return;
    const total = [...client.store.getState().records.reimbursement.values()]
      .filter((link) => link.expenseId === row.id || link.depositId === row.id)
      .reduce((sum, link) => sum + link.amount, 0);
    toast(
      total ? (
        <>
          Linked <strong>{money(total, row.currency)}</strong>
        </>
      ) : (
        "Links removed"
      ),
    );
  }

  const linkingRow = linking && rows.find((row) => row.id === linking);
  return (
    <>
      <SheetPage
        model={model}
        title="Transactions"
        subtitle="Your household’s income and expenses."
        home={home}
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
        itemOf={(row) => {
          const category = book.categoryOf(row.categoryId);
          const name = book.get(row.categoryId)?.name ?? "Uncategorized";
          return {
            icon: category ? iconNamed(category.icon) : "tag",
            title: row.payee || "No name",
            detail: [name, accountName(row.accountId)].join(" · "),
            amount: row.amount === null ? <Need text="No amount" /> : <Amount row={row} />,
            extra: (
              <LinkPill row={row} book={book} canEdit={canEdit} isOnPhone onOpen={setLinking} />
            ),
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
              const { added, errors } = source.edit([{ row, patch }]);
              if (errors[0]) return errors[0];
              const id = added[0] ?? row.id;
              if (openLinks) {
                onClose();
                setLinking(id);
              } else onSaved(id, row.isNew ? "Transaction added" : "Transaction saved");
              return undefined;
            }}
          />
        )}
        needs={{
          accounts: 1,
          title: "Add an account first",
          text: "Every transaction belongs to an account, such as a chequing account or a credit card.",
        }}
      />
      {linkingRow && linkingRow.amount !== null && linkingRow.amount > 0 && (
        <ReimbursementsDialog
          key={linkingRow.id}
          row={linkingRow}
          options={linkOptions(linkingRow, rows, reimbursement)}
          canEdit={canEdit}
          accountName={accountName}
          categoryOf={(row) => book.categoryOf(row.categoryId)?.id}
          onSave={(changes) => void saveLinks(linkingRow, changes)}
          onClose={() => setLinking(null)}
        />
      )}
    </>
  );
}
