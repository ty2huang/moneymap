import type { AssetValues, NewValue } from "@moneymap/client/assets/form";
import { valueEdit } from "@moneymap/client/data/assets";
import type { Asset } from "@moneymap/client/data/model";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { toast } from "../ui/toast";
import { AssetForm } from "./AssetForm";

export function AddAsset({ onClose }: { onClose: () => void }) {
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const home = useHomeCurrency();

  async function add(values: AssetValues, now: NewValue | null) {
    onClose();
    const id = uuidv7();
    const record: Asset = { ...values, id, soldOn: null, soldPrice: null };
    const isSaved = await saveEdits(
      client,
      [{ op: "create", kind: "asset", id, record }, ...(now ? [valueEdit(id, now, records)] : [])],
      { allOrNothing: true },
    );
    if (isSaved) toast(`Added ${values.name}`);
  }
  return (
    <AssetForm
      asset={null}
      home={home}
      onSave={(values, now) => void add(values, now)}
      onClose={onClose}
    />
  );
}
