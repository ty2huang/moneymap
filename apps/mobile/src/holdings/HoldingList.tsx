import type { Edit } from "@moneymap/client/data/model";
import { shareKey } from "@moneymap/client/data/prices";
import {
  byStock,
  type HeldStock,
  isDownloaded,
  knownSums,
  leftOutOf,
  notesOn,
  type Position,
  priceSource,
  stocksIn,
  sumsByCurrency,
} from "@moneymap/client/holdings/positions";
import { priceHistory } from "@moneymap/client/holdings/prices";
import { stockKey } from "@moneymap/client/investments/rows";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import { accountOptions } from "../accounts/options";
import {
  saveEdits,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { LeftOut } from "../household/LeftOut";
import { BESIDE_SYMBOL } from "../investments/TradeLine";
import { wholeTradeView } from "../investments/view";
import { AccountChip, ChooserChip } from "../lists/filters";
import { ALL } from "../lists/period";
import { Button, ButtonRow } from "../ui/Button";
import { Card, Empty, Part, Rows } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { changeColor, changeText } from "../ui/change";
import { confirmEdit } from "../ui/confirm";
import { DatedAmounts } from "../ui/DatedAmounts";
import { ListPage } from "../ui/Page";
import { Pill } from "../ui/Pill";
import { type Action, Actions, Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { StockLine } from "./StockLine";
import { usePositions } from "./usePositions";
import { nameOf, SORTS, sorted } from "./view";

export function HoldingList() {
  const router = useRouter();
  const { views } = useHousehold();
  const { accountId, sort } = useStore(views.holdings);
  const accounts = useHouseholdState((s) => s.records.account);
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  const positions = usePositions();
  const [open, setOpen] = useState<{ what: "menu" | "prices"; stock: HeldStock } | null>(null);
  if (!positions) {
    return (
      <ListPage>
        <Txt look="label">Adding it up…</Txt>
      </ListPage>
    );
  }
  if (!positions.length) {
    return (
      <ListPage>
        <Empty
          icon="briefcase"
          title="No holdings yet"
          text="Once there are trades, what you still hold shows here."
        >
          <Button
            label="See trades"
            onPress={() =>
              router.navigate({ pathname: "/activity", params: { page: "investments" } })
            }
          />
        </Empty>
      </ListPage>
    );
  }

  const holding = new Set(positions.map((h) => h.accountId));
  const chosen = accountId && holding.has(accountId) ? accountId : null;
  const shown = positions.filter((h) => !chosen || h.accountId === chosen);
  const long = shown.filter((h) => h.shares > 0);
  const short = shown.filter((h) => h.shares < 0);
  const notes = notesOn(shown);
  const toType = stocksIn(positions).filter((h) => !isDownloaded(h));
  const lines = (list: readonly Position[]) => (
    <Rows inset={BESIDE_SYMBOL}>
      {sorted(byStock(list), sort).map((stock) => (
        <StockLine
          key={stock.id}
          stock={stock}
          accounts={accounts}
          canEdit={canEdit}
          onOpen={() => setOpen({ what: "menu", stock })}
        />
      ))}
    </Rows>
  );
  const part = (title: string, list: readonly Position[]) =>
    list.length > 0 && (
      <Part
        title={title}
        aside={
          <View style={styles.sums}>
            {sumsByCurrency(list, home).map(({ currency, value }) => (
              <Txt key={currency} look="strong" isNumber>
                {valueText(value, currency)}
              </Txt>
            ))}
          </View>
        }
      >
        {lines(list)}
      </Part>
    );

  function openTrades(stock: HeldStock) {
    views.trades.setState({
      ...wholeTradeView,
      period: ALL,
      stock: stockKey(stock),
      accountId: chosen,
    });
    router.navigate({ pathname: "/activity", params: { page: "investments" } });
  }
  const actionsOf = (stock: HeldStock): Action[] => [
    { label: "See trades", icon: "trending", onPress: () => openTrades(stock) },
    {
      label: "Price history",
      icon: "clock",
      onPress: () => setOpen({ what: "prices", stock }),
    },
    ...(canEdit
      ? [
          {
            label: "Type in a price",
            icon: "pencil",
            onPress: () =>
              router.navigate({ pathname: "/price-form", params: { share: shareKey(stock) } }),
          } as const,
        ]
      : []),
  ];

  const { value, gain, cost } = knownSums(shown);
  const currencies = sumsByCurrency(shown, home);
  const isAllHome = currencies.every(({ currency }) => currency === home);
  const isNet = long.length > 0 && short.length > 0;
  return (
    <ListPage>
      <LeftOut currencies={leftOutOf(shown)} what="Stocks and funds" from="the estimated total" />
      <Card style={styles.summary}>
        <Txt look="small">
          {isAllHome
            ? `Stocks and funds${isNet ? ", net" : ""}`
            : `Estimated ${isNet ? "net total" : "total"} in ${home}`}
        </Txt>
        <Txt look="amount" isNumber numberOfLines={1} adjustsFontSizeToFit>
          {valueText(value, home)}
        </Txt>
        {gain !== null && (
          <View style={styles.gain}>
            <Pill
              isLarge
              parts={[changeText(gain, home, cost)]}
              tone={gain < 0 ? "down" : "good"}
            />
          </View>
        )}
        {!isAllHome && (
          <View style={styles.subtotals}>
            {currencies.map(({ currency, value, gain, cost }) => (
              <View key={currency} style={styles.subtotal} accessible>
                <Txt look="label" style={styles.subtotalLabel}>
                  {currency} subtotal
                </Txt>
                <View style={styles.sums}>
                  <Txt look="strong" isNumber>
                    {valueText(value, currency)}
                  </Txt>
                  {gain !== null && (
                    <Txt look="small" isNumber color={changeColor(gain)}>
                      {changeText(gain, currency, cost)}
                    </Txt>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>
      <Chips>
        {holding.size > 1 && (
          <AccountChip
            options={accountOptions([...accounts.values()].filter(({ id }) => holding.has(id)))}
            accountId={chosen}
            onChoose={(accountId) => views.holdings.setState({ accountId })}
          />
        )}
        <ChooserChip
          what="Sort"
          options={(["size", "gain", "name"] as const).map((key) => ({ key, label: SORTS[key] }))}
          chosen={sort}
          isOn={sort !== "size"}
          onChoose={(sort) => views.holdings.setState({ sort })}
        />
      </Chips>
      {short.length > 0 ? (
        <>
          {part("Long", long)}
          {part("Short", short)}
        </>
      ) : (
        lines(long)
      )}
      {notes.length > 0 && (
        <Txt look="small" style={styles.notes}>
          {notes.join(" · ")}
        </Txt>
      )}
      {canEdit && toType.length > 0 && (
        <ButtonRow>
          <Button
            label="Type in prices"
            look="soft"
            icon="pencil"
            onPress={() => router.navigate("/price-form")}
          />
        </ButtonRow>
      )}
      {open?.what === "menu" && (
        <Actions
          title={nameOf(open.stock)}
          text={aboutPrice(open.stock)}
          actions={actionsOf(open.stock)}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.what === "prices" && <Prices stock={open.stock} onClose={() => setOpen(null)} />}
    </ListPage>
  );
}

const valueText = (value: number | null, currency: Currency) =>
  value === null ? "—" : money(value, currency);

const aboutPrice = (stock: HeldStock) =>
  [
    [stock.symbol, stock.exchange || "Exchange unknown"].join(" · "),
    `Price: ${priceSource(stock)}`,
  ].join("\n");

function Prices({ stock, onClose }: { stock: HeldStock; onClose: () => void }) {
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useCanEdit();
  const remove = (id: string, date: string) =>
    confirmEdit(client, {
      title: "Delete this price?",
      text: `It’s the one typed in for ${fmtDate(date)}.`,
      action: "Delete",
      isDanger: true,
      onConfirm: () =>
        void saveEdits(client, [{ op: "delete", kind: "sharePrice", id }] satisfies Edit[]),
    });
  return (
    <Sheet title={`Prices of ${stock.symbol}`} onClose={onClose}>
      <SheetBody>
        <DatedAmounts
          items={priceHistory(stock, records).map(({ typed, ...point }) => ({
            ...point,
            onDelete: typed && canEdit ? () => remove(typed.id, typed.date) : undefined,
          }))}
        />
      </SheetBody>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  summary: { padding: 16, gap: 2 },
  gain: { flexDirection: "row", paddingTop: 4 },
  subtotals: {
    gap: 10,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  subtotal: { flexDirection: "row", gap: 12 },
  subtotalLabel: { flex: 1 },
  sums: { alignItems: "flex-end" },
  notes: { paddingHorizontal: 4 },
});
