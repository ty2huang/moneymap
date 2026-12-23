import { useState, useSyncExternalStore } from "react";
import { useHousehold } from "../app/household";
import { money, sumText } from "../lib/money";
import { AddAccountFirst } from "../sheet/AddAccountFirst";
import { Need } from "../sheet/cells";
import { SheetModel } from "../sheet/SheetModel";
import { SheetPage } from "../sheet/SheetPage";
import { ELSEWHERE } from "./columns";
import { type Cost, costOf, sentIn, type TransferRow } from "./rows";
import { transferSource } from "./source";
import { TransferForm } from "./TransferForm";

export function TransfersPage() {
  const household = useHousehold();
  const [source] = useState(() => transferSource(household));
  const [model] = useState(() => new SheetModel(source));
  const { context } = useSyncExternalStore(source.subscribe, source.read);
  const { home } = context;

  return (
    <SheetPage
      model={model}
      title="Transfers"
      subtitle="Money moving between your own accounts, including card and loan payments."
      home={home}
      totals={(shown) => {
        const sum = (cents: (row: TransferRow) => number) =>
          sumText(
            shown.map((row) => ({ cents: cents(row), currency: sentIn(row, home) })),
            home,
          );
        const lost = (what: Cost["what"]) => (row: TransferRow) => {
          const cost = costOf(row);
          return cost?.what === what ? cost.cents : 0;
        };
        return [
          ["Sent", sum((row) => row.sent ?? 0)],
          ["Loan interest", sum(lost("interest"))],
          ["Fees", sum(lost("fee"))],
        ];
      }}
      rowMenu={() => []}
      itemOf={(row) => {
        const cost = costOf(row);
        return {
          icon: "transfer",
          title: `To ${row.to?.name ?? ELSEWHERE}`,
          detail: [`From ${row.from?.name ?? ELSEWHERE}`, row.description]
            .filter(Boolean)
            .join(" · "),
          amount:
            row.sent === null ? (
              <Need text="No amount" />
            ) : (
              <>
                {money(row.sent, sentIn(row, home))}
                {cost?.cents ? (
                  <small>
                    {money(cost.cents, sentIn(row, home))} {cost.what}
                  </small>
                ) : null}
              </>
            ),
          extra: null,
        };
      }}
      renderForm={({ row, onSaved, onRemove, onClose }) => (
        <TransferForm
          key={row.id}
          row={row}
          context={context}
          onRemove={onRemove}
          onClose={onClose}
          onSave={(patch) => {
            const { added, errors } = source.edit([{ row, patch }]);
            if (errors[0]) return errors[0];
            onSaved(added[0] ?? row.id, row.isNew ? "Transfer added" : "Transfer saved");
            return undefined;
          }}
        />
      )}
      notReady={<AddAccountFirst>Transfers move money between two accounts.</AddAccountFirst>}
    />
  );
}
