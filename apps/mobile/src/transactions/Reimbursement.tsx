import { fmtDate } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { useRouter } from "expo-router";
import { Fragment } from "react";
import { StyleSheet, View } from "react-native";
import { useCanEdit, useHouseholdState, useTransactions } from "../household/household";
import { Bar } from "../ui/Bar";
import { Button, ButtonRow } from "../ui/Button";
import { Card, Divider, Part, Tile } from "../ui/Card";
import { lookOf } from "../ui/hues";
import { Row } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { LinkPill } from "./LinkPill";

// What has paid an expense back, or what income pays back.
export function Reimbursement({ row }: { row: TransactionRow }) {
  const router = useRouter();
  const canEdit = useCanEdit();
  const links = useHouseholdState((s) => s.records.reimbursement);
  const { rows, categories, accountName } = useTransactions();
  const isExpense = row.type === "expense";
  const linked = [...links.values()].flatMap(({ expenseId, depositId, amount }) => {
    if (row.id !== (isExpense ? expenseId : depositId)) return [];
    const other = rows.find(({ id }) => id === (isExpense ? depositId : expenseId));
    return other ? [{ other, amount }] : [];
  });
  const isPart = row.reimbursable > 0 || linked.length > 0;
  // Only what has an amount can be paid back.
  const canLink = canEdit && Boolean(row.amount);
  const link = () => router.navigate({ pathname: "/links/[id]", params: { id: row.id } });
  if (!isPart) {
    return (
      canLink && (
        <ButtonRow>
          <Button
            label={isExpense ? "Link a payment that pays this back" : "Link what this pays back"}
            look="soft"
            icon="link"
            onPress={link}
          />
        </ButtonRow>
      )
    );
  }
  const total = isExpense ? row.reimbursable : (row.amount ?? 0);
  const amount = (cents: number) => money(cents, row.currency);
  return (
    <Part title={isExpense ? "Reimbursement" : "Pays back"} aside={<LinkPill row={row} />}>
      <Card>
        <View style={styles.progress} accessible>
          <Bar
            share={total ? row.linked / total : 0}
            color={colors.success}
            back={isExpense ? "#f6dfb4" : colors.track}
            height={10}
          />
          <View style={styles.sums}>
            <Txt look="label" isNumber>
              <Txt style={styles.sum}>{amount(row.linked)}</Txt>{" "}
              {isExpense ? "paid back" : "linked"}
            </Txt>
            <Txt look="label" isNumber>
              of <Txt style={styles.sum}>{amount(total)}</Txt>
            </Txt>
          </View>
        </View>
        {linked.map(({ other, amount: cents }) => (
          <Fragment key={other.id}>
            <Divider />
            <Row
              image={<Tile {...lookOf(categories.categoryOf(other.categoryId))} />}
              title={other.payee || "No name"}
              text={`${fmtDate(other.date, { month: "short", day: "numeric" })} · ${accountName(other.accountId)}`}
              value={amount(cents)}
              onPress={() =>
                router.push({ pathname: "/transaction/[id]", params: { id: other.id } })
              }
            />
          </Fragment>
        ))}
        {canLink && (
          <>
            <Divider />
            <ButtonRow>
              <Button
                label={
                  linked.length ? "Change links" : isExpense ? "Link a payment" : "Link an expense"
                }
                look="ghost"
                icon="link"
                onPress={link}
              />
            </ButtonRow>
          </>
        )}
      </Card>
    </Part>
  );
}

const styles = StyleSheet.create({
  progress: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, gap: 8 },
  sums: { flexDirection: "row", justifyContent: "space-between" },
  sum: { fontWeight: "600" },
});
