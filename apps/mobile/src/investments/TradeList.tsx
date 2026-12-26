import { startFor } from "@moneymap/client/data/startDate";
import {
  REPORT_FILTERS,
  type Stock,
  stockKey,
  type TradeRow,
  totalsOf,
} from "@moneymap/client/investments/rows";
import { stocksIn } from "@moneymap/client/investments/stocks";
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
import { AccountChip, ChooserChip, DatesChip, ReportPartChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { NothingYet } from "../lists/NothingYet";
import { ALL } from "../lists/period";
import { Chips } from "../ui/Chip";
import { type Option, SearchBox } from "../ui/Sheet";
import { Sums, sumsOf } from "../ui/Sums";
import { colors } from "../ui/theme";
import { BESIDE_SYMBOL, SymbolTile, TradeLine } from "./TradeLine";
import { tradesShown, tradesStillThere, wholeTradeView } from "./view";

function stockOptions(rows: readonly TradeRow[]): Option[] {
  const names = new Map(rows.map((row) => [stockKey(row), row.name]));
  return stocksIn(rows)
    .sort((a: Stock, b: Stock) => a.symbol.localeCompare(b.symbol))
    .map((stock) => {
      const key = stockKey(stock);
      const name = names.get(key);
      return {
        key,
        label: name || key,
        ...(name && { text: key }),
        image: <SymbolTile symbol={stock.symbol} />,
      };
    });
}

export function TradeList() {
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
            <ReportPartChip
              part={view.part}
              filters={REPORT_FILTERS}
              accounts={accounts}
              onRemove={() => store.setState({ part: null })}
            />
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
          <Sums sums={sumsOf(totalsOf(shown), home, { Sold: colors.success })} />
        </>
      }
      empty={
        rows.length ? (
          <NothingFound
            what="trades"
            onClear={() => store.setState({ ...wholeTradeView, period: ALL })}
          />
        ) : (
          <NothingYet
            icon="trending"
            title="No trades yet"
            text="Add the stocks and funds that your household buys and sells."
            add={{ label: "Add a trade", href: "/trade-form/new" }}
            accounts={accounts}
            needs={{
              title: "Add an investment account first",
              text: "Trades belong to one, such as a TFSA or an RRSP.",
              type: "tfsa",
            }}
          />
        )
      }
      renderRow={(row) => <TradeLine row={row} account={accountName(row.accountId)} />}
    />
  );
}
