import { cashChange, isSameStock, isSplit, type TradeRow } from "@moneymap/client/investments/rows";
import { stockLabel, titleOf } from "@moneymap/client/investments/stocks";
import type { Filters } from "@moneymap/client/lib/filters";
import { sumText } from "@moneymap/client/lib/money";
import { E8, priceText, sharesText } from "@moneymap/client/lib/shares";
import { useState, useSyncExternalStore } from "react";
import { useHousehold } from "../app/household";
import { Need } from "../sheet/cells";
import { SheetModel } from "../sheet/SheetModel";
import { SheetPage } from "../sheet/SheetPage";
import { Amount } from "./columns";
import { tradeSource } from "./source";
import { TradeForm } from "./TradeForm";

function quantityText({ shares, price, currency }: TradeRow, account: string) {
  const parts = [
    shares === null ? "No shares" : `${sharesText(shares)} share${shares === E8 ? "" : "s"}`,
  ];
  if (price) parts.push(`at ${priceText(price, currency)}`);
  else if (isSplit({ price })) parts.push("from a split");
  return `${parts.join(" ")} · ${account}`;
}

// What these trades leave of their stock, if it's only one.
function sharesLeft([first, ...others]: TradeRow[]): [label: string, value: string][] {
  if (!first?.symbol || others.some((row) => !isSameStock(row, first))) return [];
  const left = [first, ...others].reduce(
    (sum, { side, shares }) => sum + (side === "buy" ? 1 : -1) * (shares ?? 0),
    0,
  );
  return [[`${stockLabel(first)} shares`, sharesText(left)]];
}

export function InvestmentsPage({ filters }: { filters: Filters | undefined }) {
  const household = useHousehold();
  const [source] = useState(() => tradeSource(household));
  const [model] = useState(() => new SheetModel(source, filters));
  const { context } = useSyncExternalStore(source.subscribe, source.read);
  const { home, accountName } = context;

  return (
    <SheetPage
      model={model}
      title="Investments"
      subtitle="Stocks and funds your household has bought and sold."
      home={home}
      totals={(shown) => {
        const sum = (cents: (row: TradeRow) => number) =>
          sumText(
            shown.map((row) => ({ cents: cents(row), currency: row.currency })),
            home,
          );
        const traded = (side: TradeRow["side"]) => (row: TradeRow) =>
          row.side === side ? Math.abs(cashChange(row) ?? 0) : 0;
        const totals: [label: string, value: string][] = [
          ...sharesLeft(shown),
          ["Bought", sum(traded("buy"))],
          ["Sold", sum(traded("sell"))],
        ];
        if (shown.some(({ fee }) => fee)) totals.push(["Fees", sum(({ fee }) => fee)]);
        return totals;
      }}
      rowMenu={() => []}
      itemOf={(row) => ({
        icon: "trending",
        title: titleOf(row),
        detail: quantityText(row, accountName(row.accountId)),
        amount: cashChange(row) === null ? <Need text="Not complete" /> : <Amount row={row} />,
        extra: null,
      })}
      renderForm={({ row, onSaved, onRemove, onClose }) => (
        <TradeForm
          key={row.id}
          row={row}
          context={context}
          onRemove={onRemove}
          onClose={onClose}
          onSave={(patch) => {
            const { added, errors } = source.edit([{ row, patch }]);
            if (errors[0]) return errors[0];
            onSaved(added[0] ?? row.id, row.isNew ? "Trade added" : "Trade saved");
            return undefined;
          }}
        />
      )}
      needs={{
        accounts: 1,
        title: "Add an investment account first",
        text: "Trades are recorded in an investment account, such as a TFSA, an RRSP or a non-registered account.",
      }}
    />
  );
}
