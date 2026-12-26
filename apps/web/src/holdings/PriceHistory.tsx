import type { SharePrice } from "@moneymap/client/data/model";
import type { Share } from "@moneymap/client/data/prices";
import type { HeldStock } from "@moneymap/client/holdings/positions";
import { priceHistory } from "@moneymap/client/holdings/prices";
import { fmtDate } from "@moneymap/client/lib/dates";
import { useHouseholdState } from "../app/household";
import { DatedList } from "../ui/DatedList";
import { Dialog } from "../ui/Dialog";

interface Props {
  share: Share & Pick<HeldStock, "priceFrom">;
  canEdit: boolean;
  onDelete: (price: SharePrice) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function PriceHistory({ share, canEdit, onDelete, ...dialog }: Props) {
  const records = useHouseholdState((s) => s.records);
  const items = priceHistory(share, records).map(({ typed, ...point }) => ({
    ...point,
    ...(typed &&
      canEdit && {
        onDelete: () => onDelete(typed),
        deleteLabel: `Delete the price from ${fmtDate(point.date)}`,
      }),
  }));
  return (
    <Dialog title="Price history" description={share.symbol} {...dialog}>
      <DatedList title="Prices" amount="Price" items={items} />
    </Dialog>
  );
}
