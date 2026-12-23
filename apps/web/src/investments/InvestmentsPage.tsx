import { useState, useSyncExternalStore } from "react";
import { useHousehold } from "../app/household";
import { sumText } from "../lib/money";
import { priceText, sharesText } from "../lib/shares";
import { AddAccountFirst } from "../sheet/AddAccountFirst";
import { Need } from "../sheet/cells";
import { SheetModel } from "../sheet/SheetModel";
import { SheetPage } from "../sheet/SheetPage";
import { Amount, SIDES } from "./columns";
import { cashChange, isSplit, type TradeRow } from "./rows";
import { tradeSource } from "./source";
import { TradeForm } from "./TradeForm";

function quantityText({ shares, price, currency, side, ...row }: TradeRow, account: string) {
  const parts = [SIDES[side], shares === null ? "" : sharesText(shares)];
  if (price) parts.push(`at ${priceText(price, currency)}`);
  else if (isSplit({ price })) parts.push("from a split");
  return [parts.filter(Boolean).join(" "), account, row.description].filter(Boolean).join(" · ");
}

interface Props {
  accountId: string | undefined;
  symbol: string | undefined;
}

export function InvestmentsPage({ accountId, symbol }: Props) {
  const household = useHousehold();
  const [source] = useState(() => tradeSource(household));
  const [model] = useState(() => {
    if (!accountId && !symbol) return new SheetModel(source);
    return new SheetModel(source, {
      ...(accountId && { account: { keys: [accountId] } }),
      ...(symbol && { symbol: { keys: [symbol] } }),
    });
  });
  const { context } = useSyncExternalStore(source.subscribe, source.read);
  const { home, accountName } = context;

  return (
    <SheetPage
      model={model}
      title="Investments"
      subtitle="Every share you’ve bought and sold."
      home={home}
      totals={(shown) => {
        const sum = (cents: (row: TradeRow) => number) =>
          sumText(
            shown.map((row) => ({ cents: cents(row), currency: row.currency })),
            home,
          );
        const traded = (side: TradeRow["side"]) => (row: TradeRow) =>
          row.side === side ? Math.abs(cashChange(row) ?? 0) : 0;
        return [
          ["Bought", sum(traded("buy"))],
          ["Sold", sum(traded("sell"))],
          ["Fees", sum((row) => row.fee)],
        ];
      }}
      rowMenu={() => []}
      itemOf={(row) => ({
        icon: "trending",
        title: row.symbol || "No symbol",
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
      notReady={
        <AddAccountFirst>
          Trades belong to an investment account, such as a TFSA, an RRSP or a non-registered one.
        </AddAccountFirst>
      }
    />
  );
}
