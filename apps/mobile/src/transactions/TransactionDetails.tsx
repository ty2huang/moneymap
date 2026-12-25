import { fmtDate } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import { TYPES } from "@moneymap/client/transactions/payees";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { StyleSheet, View } from "react-native";
import { FormPage } from "../ui/FormPage";
import { Txt } from "../ui/Txt";
import type { TransactionData } from "./book";

interface Props {
  row: TransactionRow;
  data: TransactionData;
  onClose: () => void;
}

// For people who can't change it.
export function TransactionDetails({ row, data: { categories, accountName }, onClose }: Props) {
  const lines = [
    ["Type", TYPES[row.type]],
    ["Amount", row.amount === null ? "No amount" : money(row.amount, row.currency)],
    ["Paid to / from", row.payee],
    ["Category", categories.pathOf(row.categoryId) || "Uncategorized"],
    [
      "Date",
      fmtDate(row.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" }),
    ],
    ["Account", accountName(row.accountId)],
    ["Description", row.description],
    ["Reimbursable", row.reimbursable ? money(row.reimbursable, row.currency) : ""],
  ] as const;
  return (
    <FormPage title="Transaction" onClose={onClose}>
      {lines.map(
        ([label, text]) =>
          text !== "" && (
            <View key={label} style={styles.line} accessible>
              <Txt look="label">{label}</Txt>
              <Txt selectable>{text}</Txt>
            </View>
          ),
      )}
    </FormPage>
  );
}

const styles = StyleSheet.create({ line: { gap: 2 } });
