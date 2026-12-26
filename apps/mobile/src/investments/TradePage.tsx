import { SIDES, titleOf } from "@moneymap/client/investments/stocks";
import { money } from "@moneymap/client/lib/money";
import { priceText, sharesText } from "@moneymap/client/lib/shares";
import { useRouter } from "expo-router";
import { useTrades } from "../household/household";
import { MissingPage } from "../records/MissingPage";
import { RecordPage } from "../records/RecordPage";
import { useRecord } from "../records/useRecord";
import { hueOf, SymbolTile, tradeAmount } from "./TradeLine";

export function TradePage() {
  const router = useRouter();
  const { rows, accountName } = useTrades();
  const { row, back, remove } = useRecord("trade", rows);
  if (!row) return <MissingPage what="trade" onBack={back} />;

  const { text, color } = tradeAmount(row);
  return (
    <RecordPage
      title="Trade"
      id={row.id}
      image={<SymbolTile symbol={row.symbol} hue={hueOf(row)} scale={1.4} />}
      name={row.name || titleOf(row)}
      amount={text}
      amountColor={color}
      date={row.date}
      facts={[
        { label: "Type", text: SIDES[row.side] },
        { label: "Symbol", text: row.symbol },
        { label: "Exchange", text: row.exchange },
        { label: "Shares", text: row.shares === null ? "" : sharesText(row.shares) },
        {
          label: "Share price",
          text: row.price === null ? "" : priceText(row.price, row.currency),
        },
        { label: "Fee", text: row.fee ? money(row.fee, row.currency) : "" },
        { label: "Account", text: accountName(row.accountId) },
        { label: "Description", text: row.description },
      ]}
      deleting="It will be removed for everyone in the household, and your holdings will change to match."
      onEdit={() => router.navigate({ pathname: "/trade-form/[id]", params: { id: row.id } })}
      onDelete={remove}
      onBack={back}
    />
  );
}
