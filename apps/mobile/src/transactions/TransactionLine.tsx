import { type CategoryBook, isUnsorted } from "@moneymap/client/categories/book";
import { money } from "@moneymap/client/lib/money";
import { signedCents, type TransactionRow } from "@moneymap/client/transactions/rows";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Tile } from "../ui/Card";
import { lookOf } from "../ui/hues";
import { Pill } from "../ui/Pill";
import { Row } from "../ui/Row";
import { colors } from "../ui/theme";
import { LinkPill } from "./LinkPill";

interface Props {
  row: TransactionRow;
  categories: CategoryBook;
  // Left out where they're all in the same one.
  account?: string;
  canEdit: boolean;
}

export const amountText = (row: TransactionRow) =>
  row.amount === null ? "No amount" : money(signedCents(row) ?? 0, row.currency, { signed: true });

export const amountColor = ({ amount, type }: TransactionRow) => {
  if (amount === null) return colors.warning;
  return type === "income" ? colors.success : colors.text;
};

export function TransactionLine({ row, categories, account, canEdit }: Props) {
  const router = useRouter();
  const category = categories.get(row.categoryId);
  const missing = category ? "subcategory" : "category";
  return (
    <Row
      image={<Tile {...lookOf(categories.categoryOf(row.categoryId))} />}
      title={row.payee || "No name"}
      text={[category?.name, account].filter(Boolean).join(" · ")}
      value={amountText(row)}
      valueColor={amountColor(row)}
      onPress={() => router.navigate({ pathname: "/transaction/[id]", params: { id: row.id } })}
    >
      <View style={styles.pills}>
        {isUnsorted(categories, row.categoryId) && (
          <Pill parts={[canEdit ? `Add a ${missing}` : `No ${missing}`]} tone="warning" />
        )}
        <LinkPill row={row} />
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 4, paddingTop: 3 },
});
