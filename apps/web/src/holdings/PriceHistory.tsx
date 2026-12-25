import type { SharePrice } from "@moneymap/client/data/model";
import { pricesOf, type Share } from "@moneymap/client/data/prices";
import { fmtDate } from "@moneymap/client/lib/dates";
import { priceText } from "@moneymap/client/lib/shares";
import { useHouseholdState } from "../app/household";
import { DatedList } from "../ui/DatedList";
import { Dialog } from "../ui/Dialog";
import type { HeldStock } from "./positions";

interface Props {
  share: Share & Pick<HeldStock, "priceFrom">;
  canEdit: boolean;
  onDelete: (price: SharePrice) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function PriceHistory({ share, canEdit, onDelete, ...dialog }: Props) {
  const records = useHouseholdState((s) => s.records);
  const trades = [...records.trade.values()]
    .filter(
      (t) =>
        t.symbol === share.symbol &&
        t.exchange === share.exchange &&
        t.price &&
        records.account.get(t.accountId)?.currency === share.currency,
    )
    .map((t) => ({
      id: t.id,
      date: t.date,
      text: priceText(t.price ?? 0, share.currency),
      note: t.side === "buy" ? "Bought" : "Sold",
    }));
  const typed = pricesOf(share, records).map((p) => ({
    id: p.id,
    date: p.date,
    text: priceText(p.price, share.currency),
    note: "Typed in",
    ...(canEdit && {
      onDelete: () => onDelete(p),
      deleteLabel: `Delete the price from ${fmtDate(p.date)}`,
    }),
  }));
  const { priceFrom, currency } = share;
  const downloaded =
    priceFrom?.what === "market"
      ? [
          {
            id: "market",
            date: priceFrom.date,
            text: priceText(priceFrom.quoted, currency),
            note: "Yahoo Finance",
          },
        ]
      : [];
  return (
    <Dialog title="Price history" description={share.symbol} {...dialog}>
      <DatedList title="Prices" amount="Price" items={[...downloaded, ...typed, ...trades]} />
    </Dialog>
  );
}
