import { startFor } from "@moneymap/client/data/startDate";
import { cashChange, type Stock, stockKey, type TradeRow } from "@moneymap/client/investments/rows";
import { stocksIn } from "@moneymap/client/investments/stocks";
import { sumTexts } from "@moneymap/client/lib/money";
import { useRouter } from "expo-router";
import { useDeferredValue, useMemo } from "react";
import { useStore } from "zustand";
import { accountOptions } from "../accounts/options";
import {
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useSettings,
  useToday,
  useTrades,
} from "../household/household";
import { DatedList } from "../lists/DatedList";
import { AccountChip, ChooserChip, DatesChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { type Option, SearchBox } from "../ui/Sheet";
import { Sums } from "../ui/Sums";
import { colors } from "../ui/theme";
import { BESIDE_SYMBOL, SymbolTile, TradeLine } from "./TradeLine";
import { tradesShown, tradesStillThere, wholeTradeView } from "./view";

function stockOptions(rows: readonly TradeRow[]): Option[] {
  const names = new Map(rows.map((row) => [stockKey(row), row.name]));
  return stocksIn(rows)
    .sort((a: Stock, b: Stock) => a.symbol.localeCompare(b.symbol))
    .map((stock) => {
      const key = stockKey(stock);
      return {
        key,
        label: names.get(key) || key,
        image: <SymbolTile symbol={stock.symbol} />,
      };
    });
}

export function TradeList() {
  const router = useRouter();
  const { trades: store } = useHousehold().views;
  const data = useTrades();
  const home = useHomeCurrency();
  const startFrom = startFor(useSettings(), "investments");
  const chosen = useStore(store);
  const view = useMemo(() => tradesStillThere(chosen, data, startFrom), [chosen, data, startFrom]);
  // Typing stays quick while the list catches up.
  const filter = useDeferredValue(view);
  const canEdit = useCanEdit();
  const today = useToday();
  const shown = useMemo(
    () => tradesShown(data, filter, startFrom, today),
    [data, filter, startFrom, today],
  );
  const { rows, accounts, accountName } = data;
  const canAdd = canEdit && accounts.some((a) => !a.disabledOn);
  const sum = (cents: (row: TradeRow) => number) =>
    sumTexts(
      shown.map((row) => ({ cents: cents(row), currency: row.currency })),
      home,
    );
  const traded = (side: TradeRow["side"]) =>
    sum((row) => (row.side === side ? Math.abs(cashChange(row) ?? 0) : 0));
  return (
    <DatedList
      rows={shown}
      view={store}
      inset={BESIDE_SYMBOL}
      hasFab={canAdd}
      header={
        <>
          <SearchBox label="Search trades" value={view.q} onChange={(q) => store.setState({ q })} />
          <Chips>
            <DatesChip
              rows={rows}
              period={view.period}
              startFrom={startFrom}
              today={today}
              onChoose={(period) => store.setState({ period })}
            />
            <AccountChip
              options={accountOptions(accounts, { withDisabled: true })}
              accountId={view.accountId}
              onChoose={(accountId) => store.setState({ accountId })}
            />
            <ChooserChip<string | null>
              what="Stock or fund"
              {...(view.stock === null && { text: "Stock or fund" })}
              options={[{ key: null, label: "All stocks and funds" }, ...stockOptions(rows)]}
              chosen={view.stock}
              isOn={view.stock !== null}
              onChoose={(stock) => store.setState({ stock })}
            />
          </Chips>
          <Sums
            sums={[
              { label: "Bought", texts: traded("buy") },
              { label: "Sold", texts: traded("sell"), color: colors.success },
              ...(shown.some(({ fee }) => fee)
                ? [{ label: "Fees", texts: sum(({ fee }) => fee) }]
                : []),
            ]}
          />
        </>
      }
      empty={
        rows.length ? (
          <NothingFound what="trades" onClear={() => store.setState(wholeTradeView)} />
        ) : (
          <Empty
            icon="trending"
            title={accounts.length ? "No trades yet" : "Add an investment account first"}
            text={
              accounts.length
                ? "Add the stocks and funds that your household buys and sells."
                : "Trades belong to one, such as a TFSA or an RRSP."
            }
          >
            {canAdd ? (
              <Button
                label="Add a trade"
                icon="plus"
                onPress={() => router.navigate("/trade-form/new")}
              />
            ) : (
              canEdit && (
                <Button
                  label="Add an account"
                  icon="plus"
                  onPress={() =>
                    router.navigate({
                      pathname: "/account-form/[id]",
                      params: { id: "new", type: "tfsa" },
                    })
                  }
                />
              )
            )}
          </Empty>
        )
      }
      renderRow={(row) => <TradeLine row={row} account={accountName(row.accountId)} />}
    />
  );
}
