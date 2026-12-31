import { lacksSub } from "@moneymap/client/categories/book";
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
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { CategoryChooser, SubcategoryChooser } from "./choosers";
import { Reimbursement } from "./Reimbursement";
import { amountColor, amountText } from "./TransactionLine";

export function TransactionPage() {
  const router = useRouter();
  const { client } = useHousehold();
  const { rows, categories, accountName } = useTransactions();
  const { row, back, remove } = useRecord("transaction", rows);
  const canEdit = useCanEdit();
  const [choosing, setChoosing] = useState<"category" | "subcategory" | null>(null);
  if (!row) return <MissingPage what="transaction" onBack={back} />;

  function changeCategory(row: TransactionRow, categoryId: string | null) {
    const planned = planFormEdit(row, { categoryId }, client.store.getState().records);
    if ("error" in planned) toast(planned.error, "bad");
    else if (planned.edit) void saveEdits(client, [planned.edit]);
  }

  const category = categories.categoryOf(row.categoryId);
  const sub = categories.subOf(row.categoryId);
  const isSubMissing = lacksSub(categories, row.categoryId);
  // Someone else can delete the category meanwhile.
  if (choosing === "subcategory" && !category) setChoosing(null);
  const chooser = {
    book: categories,
    categoryId: row.categoryId,
    onChange: (categoryId: string | null) => changeCategory(row, categoryId),
    onClose: () => setChoosing(null),
  };
  return (
    <RecordPage
      title="Transaction"
      id={row.id}
      image={<Tile {...lookOf(category)} size={60} />}
      name={row.payee || "No name"}
      amount={amountText(row)}
      amountColor={amountColor(row)}
      date={row.date}
      facts={[
        {
          label: "Category",
          text: category?.name ?? (canEdit ? "Add a category" : "No category"),
          ...(!category && { color: colors.warning }),
          ...(canEdit && { onPress: () => setChoosing("category") }),
        },
        {
          label: "Subcategory",
          text:
            sub?.name ?? (isSubMissing ? (canEdit ? "Add a subcategory" : "No subcategory") : ""),
          ...(isSubMissing && { color: colors.warning }),
          ...(canEdit && { onPress: () => setChoosing("subcategory") }),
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
      {choosing === "category" && <CategoryChooser type={row.type} {...chooser} />}
      {choosing === "subcategory" && <SubcategoryChooser {...chooser} />}
    </RecordPage>
  );
}
