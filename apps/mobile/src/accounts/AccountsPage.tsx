import {
  accountOrder,
  balanceNote,
  creditUsed,
  institutionInitials,
  sumsOf,
  totalOf,
} from "@moneymap/client/accounts/accountList";
import { ACCOUNT_GROUPS, ACCOUNT_TYPES, groupOf } from "@moneymap/client/data/accounts";
import type { Account, Patch } from "@moneymap/client/data/model";
import type { Balance } from "@moneymap/client/data/reports";
import { todayISO } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import type { IconName } from "@moneymap/client/look/icons";
import { institutionColor } from "@moneymap/client/look/people";
import { useRouter } from "expo-router";
import { Fragment, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  saveEdits,
  useBalances,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { ALL, wholeView } from "../transactions/view";
import { AddButton } from "../ui/AddButton";
import { Button, TextLink } from "../ui/Button";
import { Card, Divider, Empty, Tile } from "../ui/Card";
import { confirm } from "../ui/confirm";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { type Action, Actions } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";

export function AccountsPage() {
  const router = useRouter();
  const { people } = useHousehold();
  const records = useHouseholdState((s) => s.records.account);
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  const balances = useBalances()?.accounts;
  const [isShowingDisabled, setIsShowingDisabled] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const accounts = [...records.values()];
  const disabledCount = accounts.filter((a) => a.disabledOn).length;
  const visible = accounts
    .filter((a) => isShowingDisabled || !a.disabledOn)
    .sort(accountOrder(balances, home));
  const sums = sumsOf(accounts, balances, home);
  const opened = openId ? records.get(openId) : undefined;
  const add = () => router.navigate("/account/new");
  const ownerOf = ({ ownerId }: Account) =>
    ownerId
      ? (people.find((p) => p.userId === ownerId)?.name.split(" ")[0] ?? "Former member")
      : "Joint";
  return (
    <Page
      title="Accounts"
      action={canEdit && accounts.length > 0 && <AddButton what="account" onPress={add} />}
    >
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
          <Card>
            <Sum icon="landmark" label="Held in accounts" text={sums.held} />
            <Sum icon="card" label="Owed" text={sums.owed} />
            <Sum icon="wallet" label="Net, accounts only" text={sums.net} isResult />
          </Card>
          {ACCOUNT_GROUPS.map(({ group, label, icon }) => {
            const rows = visible.filter((a) => groupOf(a) === group);
            if (!rows.length) return null;
            const active = rows.filter((a) => !a.disabledOn);
            return (
              <Card key={group}>
                <View style={styles.group} accessible accessibilityRole="header">
                  <Tile icon={icon} />
                  <Txt look="strong" style={styles.grow}>
                    {label}
                  </Txt>
                  <Txt look="strong" isNumber style={styles.sumText}>
                    {totalOf(active, balances, home)}
                  </Txt>
                </View>
                {rows.map((account) => (
                  <Fragment key={account.id}>
                    <Divider />
                    <Row
                      account={account}
                      owner={ownerOf(account)}
                      balance={balances?.get(account.id)}
                      home={home}
                      onPress={() => setOpenId(account.id)}
                    />
                  </Fragment>
                ))}
              </Card>
            );
          })}
          {disabledCount > 0 && (
            <View style={styles.disabledLink}>
              <TextLink
                label={isShowingDisabled ? "Hide disabled" : `Show disabled (${disabledCount})`}
                onPress={() => setIsShowingDisabled((now) => !now)}
              />
            </View>
          )}
        </>
      )}
      {opened && <AccountActions account={opened} onClose={() => setOpenId(null)} />}
    </Page>
  );
}

interface SumProps {
  icon: IconName;
  label: string;
  text: string;
  isResult?: boolean;
}

const Sum = ({ icon, label, text, isResult = false }: SumProps) => (
  <View style={[styles.sum, isResult && styles.result]} accessible>
    <Icon name={icon} size={18} color={isResult ? colors.text : colors.text3} />
    <Txt look={isResult ? "strong" : "label"} style={styles.grow}>
      {label}
    </Txt>
    <Txt look={isResult ? "heading" : "strong"} isNumber style={styles.sumText}>
      {text}
    </Txt>
  </View>
);

interface RowProps {
  account: Account;
  owner: string;
  // Undefined until the server has worked it out.
  balance: Balance | undefined;
  home: Currency;
  onPress: () => void;
}

function Row({ account: a, owner, balance, home, onPress }: RowProps) {
  const badge = institutionColor(a.institution || a.name) ?? colors.text3;
  const used = balance && creditUsed(a, balance);
  const note = used
    ? `${Math.round(used.share * 100)}% of ${used.limit}`
    : balance && balanceNote(a, balance);
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onPress}
    >
      <View style={[styles.badge, { backgroundColor: `${badge}22` }]}>
        <Txt look="small" color={badge} style={styles.badgeText} allowFontScaling={false}>
          {institutionInitials(a.institution || a.name)}
        </Txt>
      </View>
      <View style={[styles.grow, a.disabledOn && styles.disabled]}>
        <Txt look="strong" numberOfLines={1}>
          {a.name}
        </Txt>
        <Txt look="small" numberOfLines={1}>
          {[
            a.disabledOn && "Disabled",
            ACCOUNT_TYPES[a.type].label,
            a.last4 && `••${a.last4}`,
            owner,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Txt>
      </View>
      <View style={[styles.amounts, a.disabledOn && styles.disabled]}>
        <Txt look="strong" isNumber>
          {balance ? money(balance.amount, a.currency) : "…"}
        </Txt>
        {note && <Txt look="small">{note}</Txt>}
        {balance?.home != null && a.currency !== home && (
          <Txt look="small">≈ {money(balance.home, home)}</Txt>
        )}
      </View>
    </Pressable>
  );
}

function AccountActions({ account: a, onClose }: { account: Account; onClose: () => void }) {
  const router = useRouter();
  const { client, view } = useHousehold();
  const canEdit = useCanEdit();

  async function update(patch: Patch<"account">, done: string) {
    if (await saveEdits(client, [{ op: "update", kind: "account", id: a.id, patch }])) toast(done);
  }
  const actions: Action[] = [
    {
      label: "View transactions",
      icon: "list",
      onPress() {
        view.setState({ ...wholeView, accountId: a.id, period: ALL });
        router.navigate("/transactions");
      },
    },
  ];
  if (canEdit) {
    actions.push(
      {
        label: "Edit details",
        icon: "pencil",
        onPress: () => router.navigate({ pathname: "/account/[id]", params: { id: a.id } }),
      },
      a.disabledOn
        ? {
            label: "Enable account",
            icon: "rotate",
            onPress: () => void update({ disabledOn: null }, `Enabled ${a.name}`),
          }
        : {
            label: "Disable account",
            icon: "power",
            onPress: () =>
              confirm({
                title: `Disable ${a.name}?`,
                text: "It can’t be used for new transactions, and is left out of totals. You can enable it again at any time.",
                action: "Disable",
                onConfirm: () => void update({ disabledOn: todayISO() }, `Disabled ${a.name}`),
              }),
          },
    );
  }
  return <Actions title={a.name} actions={actions} onClose={onClose} />;
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  sumText: { flexShrink: 1, textAlign: "right" },
  sum: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  result: {
    minHeight: 50,
    backgroundColor: colors.surface2,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  group: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.surface2,
  },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  pressed: { backgroundColor: colors.surface2 },
  badge: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderCurve: "continuous",
  },
  badgeText: { fontWeight: "700", fontSize: 11 },
  amounts: { alignItems: "flex-end" },
  disabled: { opacity: 0.55 },
  disabledLink: { alignItems: "center", paddingVertical: 6 },
});
