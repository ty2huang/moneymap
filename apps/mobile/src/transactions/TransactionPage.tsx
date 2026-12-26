import { TYPES } from "@moneymap/client/transactions/payees";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { planFormEdit } from "@moneymap/client/transactions/rules";
import { useRouter } from "expo-router";
import { useState } from "react";
import { saveEdits, useCanEdit, useHousehold, useTransactions } from "../household/household";
import { MissingPage } from "../records/MissingPage";
import { RecordPage } from "../records/RecordPage";
import { useRecord } from "../records/useRecord";
import { Tile } from "../ui/Card";
import { lookOf } from "../ui/hues";
import { Chooser } from "../ui/Sheet";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { categoryOptions } from "./options";
import { Reimbursement } from "./Reimbursement";
import { amountColor, amountText } from "./TransactionLine";

export function TransactionPage() {
  const router = useRouter();
  const { client } = useHousehold();
  const { rows, categories, accountName } = useTransactions();
  const { row, back, remove } = useRecord("transaction", rows);
  const canEdit = useCanEdit();
  const [isChoosing, setIsChoosing] = useState(false);
  if (!row) return <MissingPage what="transaction" onBack={back} />;

  function changeCategory(row: TransactionRow, categoryId: string | null) {
    const planned = planFormEdit(row, { categoryId }, client.store.getState().records);
    if ("error" in planned) toast(planned.error, "bad");
    else if (planned.edit) void saveEdits(client, [planned.edit]);
  }

  const category = categories.pathOf(row.categoryId);
  return (
    <RecordPage
      title="Transaction"
      id={row.id}
      image={<Tile {...lookOf(categories.categoryOf(row.categoryId))} size={60} />}
      name={row.payee || "No name"}
      amount={amountText(row)}
      amountColor={amountColor(row)}
      date={row.date}
      facts={[
        {
          label: "Category",
          text: category || (canEdit ? "Add a category" : "No category"),
          ...(!category && { color: colors.warning }),
          ...(canEdit && { onPress: () => setIsChoosing(true) }),
        },
        { label: "Account", text: accountName(row.accountId) },
        { label: "Type", text: TYPES[row.type] },
        { label: "Description", text: row.description },
      ]}
      deleting={`${row.payee || "It"} will be removed for everyone in the household.${row.linked > 0 ? " Its reimbursement links will be removed too." : ""}`}
      onEdit={() => router.navigate({ pathname: "/transaction-form/[id]", params: { id: row.id } })}
      onDelete={remove}
      onBack={back}
    >
      <Reimbursement row={row} />
      {isChoosing && (
        <Chooser<string | null>
          title="Category"
          options={[
            { key: null, label: "No category" },
            ...categoryOptions(categories, row.type, row.categoryId),
          ]}
          chosen={row.categoryId}
          onChoose={(categoryId) => changeCategory(row, categoryId)}
          onClose={() => setIsChoosing(false)}
        />
      )}
    </RecordPage>
  );
}
