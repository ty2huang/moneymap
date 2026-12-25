import type { Account } from "@moneymap/client/data/model";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import { saveEdits, useHousehold } from "../app/household";
import { toast } from "../ui/toast";
import { AccountForm } from "./AccountForm";

export function AddAccount({ onClose }: { onClose: () => void }) {
  const { client } = useHousehold();
  async function add(values: Omit<Account, "id" | "disabledOn">) {
    onClose();
    const id = uuidv7();
    const record = { ...values, id, disabledOn: null };
    const isSaved = await saveEdits(client, [{ op: "create", kind: "account", id, record }]);
    if (isSaved) toast(`Added ${values.name}`);
  }
  return <AccountForm account={null} onSave={(values) => void add(values)} onClose={onClose} />;
}
