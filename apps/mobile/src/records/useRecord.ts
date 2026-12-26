import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { saveEdits, useHousehold } from "../household/household";
import { toast } from "../ui/toast";

type Kind = "transaction" | "transfer" | "trade";
const DELETED: Record<Kind, string> = {
  transaction: "Transaction deleted",
  transfer: "Transfer deleted",
  trade: "Trade deleted",
};

// The one that the page's address names. Undefined if someone else has deleted it.
export function useRecord<R extends { id: string }>(kind: Kind, rows: readonly R[]) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { client } = useHousehold();
  // Still shows while the page closes.
  const [deleted, setDeleted] = useState<R>();
  const row = rows.find((r) => r.id === id) ?? deleted;
  const back = () => router.back();
  function remove() {
    if (!row || deleted) return;
    setDeleted(row);
    back();
    void saveEdits(client, [{ op: "delete", kind, id: row.id }]).then(
      (isSaved) => isSaved && toast(DELETED[kind]),
    );
  }
  return { row, back, remove };
}
