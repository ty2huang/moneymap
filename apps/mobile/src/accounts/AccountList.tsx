import { accountOrder, sumsOf, totalOf } from "@moneymap/client/accounts/accountList";
import { ACCOUNT_GROUPS, groupOf, isOwed } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";
import type { Balance } from "@moneymap/client/data/reports";
import type { Currency } from "@moneymap/client/lib/money";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  useBalances,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { Button, TextLink } from "../ui/Button";
import { Card, Empty, Part, Rows } from "../ui/Card";
import { Fab } from "../ui/Fab";
import { ListPage } from "../ui/Page";
import { Sums } from "../ui/Sums";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { AccountLine } from "./AccountLine";

export function AccountList() {
  const router = useRouter();
  const { people } = useHousehold();
  const records = useHouseholdState((s) => s.records.account);
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  const balances = useBalances()?.accounts;
  const [isShowingDisabled, setIsShowingDisabled] = useState(false);
  const accounts = [...records.values()];
  const disabledCount = accounts.filter((a) => a.disabledOn).length;
  const visible = accounts
    .filter((a) => isShowingDisabled || !a.disabledOn)
    .sort(accountOrder(balances, home));
  const add = () => router.navigate("/account-form/new");
  return (
    <ListPage fab={canEdit && accounts.length > 0 && <Fab label="Add account" onPress={add} />}>
      {accounts.length === 0 ? (
        <Empty
          icon="wallet"
          title="No accounts yet"
          text="Add your chequing and savings accounts, credit cards, loans and investment accounts."
        >
          {canEdit && <Button label="Add your first account" icon="plus" onPress={add} />}
        </Empty>
      ) : (
        <>
          <Summary accounts={accounts} balances={balances} home={home} />
          {ACCOUNT_GROUPS.map(({ group, label }) => {
            const rows = visible.filter((a) => groupOf(a) === group);
            if (!rows.length) return null;
            const active = rows.filter((a) => !a.disabledOn);
            return (
              <Part
                key={group}
                title={label}
                aside={
                  <Txt look="strong" isNumber style={styles.total}>
                    {totalOf(active, balances, home)}
                  </Txt>
                }
              >
                <Rows>
                  {rows.map((account) => (
                    <AccountLine
                      key={account.id}
                      account={account}
                      people={people}
                      balance={balances?.get(account.id)}
                      home={home}
                    />
                  ))}
                </Rows>
              </Part>
            );
          })}
          {disabledCount > 0 && (
            <View style={styles.disabled}>
              <TextLink
                label={isShowingDisabled ? "Hide disabled" : `Show disabled (${disabledCount})`}
                onPress={() => setIsShowingDisabled((now) => !now)}
              />
            </View>
          )}
        </>
      )}
    </ListPage>
  );
}

interface SummaryProps {
  accounts: readonly Account[];
  balances: ReadonlyMap<string, Balance> | undefined;
  home: Currency;
}

function Summary({ accounts, balances, home }: SummaryProps) {
  const { held, owed } = sumsOf(accounts, balances, home);
  const active = accounts.filter((a) => !a.disabledOn);
  // Without an exchange rate for all of them, it would show a wrong share.
  const isWhole = active.every((a) => balances?.get(a.id)?.home != null);
  const sizeOf = (isIn: (a: Account) => boolean) =>
    active.filter(isIn).reduce((sum, a) => sum + Math.max(0, balances?.get(a.id)?.home ?? 0), 0);
  const heldSize = sizeOf((a) => !isOwed(groupOf(a)));
  const owedSize = sizeOf((a) => isOwed(groupOf(a)));
  return (
    <Card style={styles.summary}>
      <Sums
        sums={[
          { label: "Held", texts: [held] },
          { label: "Owed", texts: [owed] },
        ]}
      />
      {isWhole && heldSize + owedSize > 0 && (
        // The amounts above say the same.
        <View
          style={styles.bar}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {heldSize > 0 && (
            <View style={[styles.part, { flexGrow: heldSize, backgroundColor: colors.accent }]} />
          )}
          {owedSize > 0 && (
            <View style={[styles.part, { flexGrow: owedSize, backgroundColor: colors.out }]} />
          )}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  total: { flexShrink: 1, textAlign: "right" },
  disabled: { alignItems: "center" },
  summary: { padding: 14, gap: 12 },
  bar: { flexDirection: "row", gap: 3, paddingHorizontal: 4 },
  part: { flexBasis: 0, minWidth: 5, height: 10, borderRadius: 5 },
});
