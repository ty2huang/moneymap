import { balanceNote, creditUsed, goesWith } from "@moneymap/client/accounts/accountList";
import { groupOf, isOwed } from "@moneymap/client/data/accounts";
import type { Account, Patch } from "@moneymap/client/data/model";
import type { Balance } from "@moneymap/client/data/reports";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import {
  ELSEWHERE,
  receivedIn,
  receivedOf,
  sentIn,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HistorySheet } from "../history/History";
import {
  saveEdits,
  useBalances,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useTrades,
  useTransactions,
  useTransfers,
} from "../household/household";
import { ownerText } from "../household/owners";
import { TradeLine } from "../investments/TradeLine";
import { DatedList } from "../lists/DatedList";
import { MissingPage } from "../records/MissingPage";
import { TransactionLine } from "../transactions/TransactionLine";
import { Bar } from "../ui/Bar";
import { Button, ButtonRow, IconButton } from "../ui/Button";
import { Card, Tile } from "../ui/Card";
import { confirmEdit } from "../ui/confirm";
import { BLUE } from "../ui/hues";
import { PageHeader } from "../ui/Page";
import { Pill } from "../ui/Pill";
import { Row } from "../ui/Row";
import { type Action, Actions } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { AccountBadge } from "./AccountBadge";
import { colorOfUse, kindText } from "./AccountLine";
import { activityIn } from "./activity";

export function AccountPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { client } = useHousehold();
  const found = useHouseholdState((s) => s.records.account.get(id));
  // Still shows while the page closes.
  const [deleted, setDeleted] = useState<Account>();
  const account = found ?? deleted;
  const back = () => router.back();
  if (!account) return <MissingPage what="account" onBack={back} />;
  const remove = () => {
    if (deleted) return;
    setDeleted(account);
    back();
    void saveEdits(client, [{ op: "delete", kind: "account", id }]).then(
      (isSaved) => isSaved && toast(`Deleted ${account.name}`),
    );
  };
  return <Found account={account} onBack={back} onDelete={remove} />;
}

interface FoundProps {
  account: Account;
  onBack: () => void;
  onDelete: () => void;
}

function Found({ account, onBack, onDelete }: FoundProps) {
  const { bottom } = useSafeAreaInsets();
  const canEdit = useCanEdit();
  const balance = useBalances()?.accounts.get(account.id);
  const { rows: transactions, categories } = useTransactions();
  const { rows: transfers } = useTransfers();
  const { rows: trades } = useTrades();
  const [open, setOpen] = useState<"menu" | "history" | null>(null);
  const items = useMemo(
    () => activityIn(account.id, { transactions, transfers, trades }),
    [account.id, transactions, transfers, trades],
  );
  return (
    <View style={styles.page}>
      <PageHeader
        title={account.name}
        onBack={onBack}
        action={<IconButton icon="more" label="More" onPress={() => setOpen("menu")} />}
      />
      <DatedList
        rows={items}
        bottom={bottom}
        header={
          <>
            <About account={account} balance={balance} />
            {canEdit && !account.disabledOn && <AddTo account={account} balance={balance} />}
          </>
        }
        empty={
          <Txt look="label" style={styles.nothing}>
            Nothing has happened in this account yet.
          </Txt>
        }
        renderRow={(item) => {
          switch (item.is) {
            case "transaction":
              return <TransactionLine row={item.row} categories={categories} canEdit={canEdit} />;
            case "transfer":
              return <TransferIn row={item.row} account={account} />;
            case "trade":
              return <TradeLine row={item.row} />;
          }
        }}
      />
      {open === "menu" && (
        <Menu
          account={account}
          onDelete={onDelete}
          onHistory={() => setOpen("history")}
          onClose={() => setOpen((now) => (now === "menu" ? null : now))}
        />
      )}
      {open === "history" && (
        <HistorySheet what="account" id={account.id} onClose={() => setOpen(null)} />
      )}
    </View>
  );
}

interface AboutProps {
  account: Account;
  // Undefined until the server has worked it out.
  balance: Balance | undefined;
}

function About({ account: a, balance }: AboutProps) {
  const { people } = useHousehold();
  const home = useHomeCurrency();
  const used = balance && creditUsed(a, balance);
  const note = balance && balanceNote(a, balance);
  const isDebt = isOwed(groupOf(a));
  return (
    <Card style={styles.about}>
      <View style={styles.what}>
        <AccountBadge account={a} size={44} />
        <View style={styles.texts}>
          <Txt look="strong">{[a.institution, kindText(a)].filter(Boolean).join(" · ")}</Txt>
          <Txt look="small">{ownerText(a.ownerId, people)}</Txt>
        </View>
        {a.disabledOn && <Pill parts={["Disabled"]} tone="warning" />}
      </View>
      <View>
        <Txt look="small">{isDebt ? "Owed now" : "Balance"}</Txt>
        <Txt look="amount" isNumber numberOfLines={1} adjustsFontSizeToFit>
          {balance ? money(balance.amount, a.currency) : "…"}
        </Txt>
        {balance?.home != null && a.currency !== home && (
          <Txt look="label">≈ {money(balance.home, home)}</Txt>
        )}
        {note && (
          <Txt
            look="label"
            {...(!isDebt && { color: balance.growth > 0 ? colors.success : colors.down })}
          >
            {note}
          </Txt>
        )}
      </View>
      {used && (
        <View style={styles.used}>
          <Bar share={used.share} height={10} color={colorOfUse(used.share)} />
          <Txt look="label">
            {Math.round(used.share * 100)}% of the {used.limit} limit
          </Txt>
        </View>
      )}
    </Card>
  );
}

// What people do most in this kind of account.
function AddTo({ account, balance }: AboutProps) {
  const router = useRouter();
  const { id } = account;
  const group = groupOf(account);
  const isDebt = isOwed(group);
  const pay = () =>
    router.navigate({
      pathname: "/transfer-form/[id]",
      params: {
        id: "new",
        toId: id,
        // Most people pay a card's whole balance, but not a loan's.
        ...(group === "credit" && balance && balance.amount > 0 && { owed: balance.amount }),
      },
    });
  return (
    <ButtonRow>
      {group === "investment" ? (
        <Button
          label="Add trade"
          icon="plus"
          onPress={() =>
            router.navigate({
              pathname: "/trade-form/[id]",
              params: { id: "new", accountId: id },
            })
          }
        />
      ) : (
        group !== "loan" && (
          <Button
            label="Add expense"
            icon="plus"
            onPress={() =>
              router.navigate({
                pathname: "/transaction-form/[id]",
                params: { id: "new", type: "expense", accountId: id },
              })
            }
          />
        )
      )}
      <Button
        label={group === "credit" ? "Pay it off" : isDebt ? "Add payment" : "Transfer"}
        look={group === "loan" ? "primary" : "soft"}
        icon="transfer"
        onPress={
          isDebt || group === "investment"
            ? pay
            : () =>
                router.navigate({
                  pathname: "/transfer-form/[id]",
                  params: { id: "new", fromId: id },
                })
        }
      />
    </ButtonRow>
  );
}

// Seen from one of its accounts.
function TransferIn({ row, account }: { row: TransferRow; account: Account }) {
  const router = useRouter();
  const isIn = row.toId === account.id;
  const cents = isIn ? receivedOf(row) : row.sent;
  const currency = isIn ? receivedIn(row, account.currency) : sentIn(row, account.currency);
  return (
    <Row
      image={<Tile icon="transfer" hue={BLUE} />}
      title={isIn && isOwed(groupOf(account)) ? "Payment" : "Transfer"}
      text={isIn ? `From ${row.from?.name ?? ELSEWHERE}` : `To ${row.to?.name ?? ELSEWHERE}`}
      value={
        cents === null ? "No amount" : money(isIn ? cents : -cents, currency, { signed: true })
      }
      valueColor={cents === null ? colors.warning : isIn ? colors.success : undefined}
      onPress={() => router.navigate({ pathname: "/transfer/[id]", params: { id: row.id } })}
    />
  );
}

interface MenuProps {
  account: Account;
  onDelete: () => void;
  onHistory: () => void;
  onClose: () => void;
}

function Menu({ account: a, onDelete, onHistory, onClose }: MenuProps) {
  const router = useRouter();
  const { client } = useHousehold();
  const canEdit = useCanEdit();

  async function update(patch: Patch<"account">, done: string) {
    if (await saveEdits(client, [{ op: "update", kind: "account", id: a.id, patch }])) toast(done);
  }
  const history: Action = { label: "Change history", icon: "history", onPress: onHistory };
  const edits: Action[] = [
    {
      label: "Edit details",
      icon: "pencil",
      onPress: () => router.navigate({ pathname: "/account-form/[id]", params: { id: a.id } }),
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
            confirmEdit(client, {
              title: `Disable ${a.name}?`,
              text: "It can’t be used for new transactions, and is left out of totals. You can enable it again at any time.",
              action: "Disable",
              onConfirm: () => void update({ disabledOn: todayISO() }, `Disabled ${a.name}`),
            }),
        },
  ];
  if (a.disabledOn) {
    edits.push({
      label: "Delete permanently",
      icon: "trash",
      isDanger: true,
      onPress() {
        const gone = goesWith(a.id, client.store.getState().records);
        confirmEdit(client, {
          title: `Delete ${a.name}?`,
          text: `${gone && `This also deletes its ${gone}. `}This can’t be undone.`,
          action: "Delete",
          isDanger: true,
          onConfirm: onDelete,
        });
      },
    });
  }
  return (
    <Actions
      title={a.name}
      text={`In MoneyMap since ${fmtDate(a.startOn)}, with ${money(a.startBalance, a.currency)}${isOwed(groupOf(a)) ? " owed" : ""}`}
      actions={canEdit ? [...edits, history] : [history]}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  nothing: { paddingVertical: 20, textAlign: "center" },
  about: { padding: 16, gap: 14 },
  what: { flexDirection: "row", alignItems: "center", gap: 12 },
  texts: { flex: 1 },
  used: { gap: 7 },
});
