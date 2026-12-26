import { fmtDate } from "@moneymap/client/lib/dates";
import type { Filters } from "@moneymap/client/lib/filters";
import { money, sumText } from "@moneymap/client/lib/money";
import { titleOf } from "@moneymap/client/transfers/form";
import { ELSEWHERE, sentIn, totalsOf } from "@moneymap/client/transfers/rows";
import { useState, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { useHousehold } from "../app/household";
import { Need } from "../sheet/cells";
import { SheetModel } from "../sheet/SheetModel";
import { SheetPage } from "../sheet/SheetPage";
import { transferSource } from "./source";
import { TransferForm } from "./TransferForm";

export function TransfersPage({ filters }: { filters: Filters | undefined }) {
  const household = useHousehold();
  const [source] = useState(() => transferSource(household));
  const [model] = useState(() => new SheetModel(source, filters));
  const { context } = useSyncExternalStore(source.subscribe, source.read);
  const { home } = context;
  const accountIds = useStore(
    model.store,
    (s) => (s.view.filters.account ?? s.view.filters.loan)?.keys,
  );
  const ownId = accountIds?.length === 1 ? accountIds[0] : undefined;

  return (
    <SheetPage
      model={model}
      title="Transfers"
      subtitle="Money moved between your household’s accounts."
      home={home}
      totals={(shown) =>
        totalsOf(shown, ownId ?? null, home).map(({ label, amounts }) => [
          label,
          sumText(amounts, home),
        ])
      }
      rowMenu={() => []}
      itemOf={(row) => {
        const arrived = fmtDate(row.receivedOn, { month: "short", day: "numeric" });
        return {
          icon: "transfer",
          title: titleOf(row),
          detail: [
            row.receivedOn === row.date ? "" : `Received ${arrived}`,
            `From ${row.from?.name ?? ELSEWHERE}`,
            row.description,
          ]
            .filter(Boolean)
            .join(" · "),
          amount:
            row.sent === null ? <Need text="No amount" /> : money(row.sent, sentIn(row, home)),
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
      needs={{
        accounts: 1,
        title: "Add an account first",
        text: "A transfer moves money into or out of an account, such as paying a credit card from a chequing account.",
      }}
    />
  );
}
