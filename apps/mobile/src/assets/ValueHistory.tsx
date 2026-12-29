import { valueHistory } from "@moneymap/client/assets/worth";
import type { Asset } from "@moneymap/client/data/model";
import { fmtDate } from "@moneymap/client/lib/dates";
import {
  saveEdits,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { confirmEdit } from "../ui/confirm";
import { DatedAmounts } from "../ui/DatedAmounts";

// What it was worth over time.
export function ValueHistory({ asset }: { asset: Asset }) {
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  const remove = (id: string, date: string) =>
    confirmEdit(client, {
      title: "Delete this value?",
      text: `Your net worth from ${fmtDate(date)} on uses the value before it instead.`,
      action: "Delete",
      isDanger: true,
      onConfirm: () => void saveEdits(client, [{ op: "delete", kind: "assetValue", id }]),
    });
  return (
    <DatedAmounts
      title="Values over time"
      items={valueHistory(asset, records, home).map(({ saved, ...point }) => ({
        ...point,
        onDelete: saved && canEdit ? () => remove(saved.id, saved.date) : undefined,
      }))}
    />
  );
}
