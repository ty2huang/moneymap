import type { Account } from "@moneymap/client/data/model";
import type { Holding } from "@moneymap/client/data/reports";
import {
  byStock,
  type CurrencySums,
  gapIn,
  type HeldStock,
  isDownloaded,
  knownSums,
  ownSumsOf,
  type Position,
  priceSource,
  sumsByCurrency,
} from "@moneymap/client/holdings/positions";
import { type Currency, money } from "@moneymap/client/lib/money";
import { priceText, roundedPrice, sharesText } from "@moneymap/client/lib/shares";
import type { CSSProperties } from "react";
import { Delta } from "../ui/Delta";
import { Icon } from "../ui/Icon";

interface Props {
  positions: readonly Position[];
  accounts: ReadonlyMap<string, Account>;
  home: Currency;
  canEdit: boolean;
  closed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  // The accounts to show its trades in.
  onOpenStock: (stock: HeldStock, accountIds: string[], anchor: Element) => void;
  onOpenPrice: (stock: HeldStock, anchor: Element) => void;
}

export function HoldingsTable({ positions, home, ...rows }: Props) {
  const long = positions.filter((h) => h.shares > 0);
  const short = positions.filter((h) => h.shares < 0);
  const total = long.length && short.length ? "Net total" : "Total";
  const currencies = sumsByCurrency(positions, home);
  const isAllHome = currencies.every(({ currency }) => currency === home);
  const section = (label: string, list: Position[]) =>
    list.length > 0 && (
      <>
        {short.length > 0 && (
          <SumRow className="is-section" label={label} sums={sumsByCurrency(list, home)} />
        )}
        {byStock(list).map((stock) => (
          <StockRows key={stock.id} stock={stock} {...rows} />
        ))}
      </>
    );
  return (
    <div
      className="pivot-scroll"
      style={{ "--feet": isAllHome ? 1 : currencies.length + 1 } as CSSProperties}
    >
      <table className="pivot holdings">
        <caption className="sr-only">Stocks and funds held now</caption>
        <thead>
          <tr>
            <th scope="col">Stock or fund</th>
            <th scope="col" className="hold-account hide-sm">
              Account
            </th>
            <th scope="col" className="hide-sm">
              Shares
            </th>
            <th
              scope="col"
              className="hide-sm"
              title="What each share was bought for, or sold for if short, before fees"
            >
              Average price
            </th>
            <th scope="col" className="hide-sm">
              Current price
            </th>
            <th scope="col" className="is-total">
              Value
            </th>
            <th scope="col" className="is-total">
              Gain or loss
            </th>
          </tr>
        </thead>
        <tbody>
          {section("Long", long)}
          {section("Short", short)}
        </tbody>
        <tfoot>
          {!isAllHome &&
            currencies.map((sums, i) => (
              <SumRow
                key={sums.currency}
                className="is-section"
                label={`${sums.currency} subtotal`}
                sums={[sums]}
                below={currencies.length - i}
              />
            ))}
          <SumRow
            label={isAllHome ? total : `Estimated ${total.toLowerCase()} in ${home}`}
            sums={[{ currency: home, ...knownSums(positions) }]}
          />
        </tfoot>
      </table>
    </div>
  );
}

interface SumRowProps {
  label: string;
  // One under the other.
  sums: readonly CurrencySums[];
  className?: string;
  // How many rows stay in view under it.
  below?: number;
}

const SumRow = ({ label, sums, className, below = 0 }: SumRowProps) => (
  <tr className={className} style={{ "--below": below } as CSSProperties}>
    <th scope="row">{label}</th>
    <td className="hide-sm" colSpan={4} />
    <Totals sums={sums} />
  </tr>
);

const Totals = ({ sums }: { sums: readonly CurrencySums[] }) => (
  <>
    <td className="is-total">
      {sums.map(({ currency, value }) => (
        <div key={currency}>{value === null ? "—" : money(value, currency)}</div>
      ))}
    </td>
    <td className="is-total">
      {sums.map(({ currency, gain, cost }) => (
        <div key={currency}>
          <Delta cents={gain} of={cost} currency={currency} />
        </div>
      ))}
    </td>
  </>
);

type StockRowsProps = Omit<Props, "positions" | "home"> & { stock: HeldStock };

function StockRows(props: StockRowsProps) {
  const { stock, accounts, canEdit, closed, onToggle, onOpenStock, onOpenPrice } = props;
  const { symbol, exchange, name, currency, parts, isUnclear } = stock;
  const nameOf = ({ accountId }: Holding) => accounts.get(accountId)?.name ?? "";
  const isSplit = parts.length > 1;
  const isOpen = isSplit && !closed.has(stock.id);
  const idsOf = (list: readonly Holding[]) => list.map((h) => h.accountId);
  const openTitle = `${[symbol, exchange || "exchange unknown", name].filter(Boolean).join(" · ")}. See its trades`;
  const priceOf = (price: number | null) =>
    price === null ? "—" : priceText(roundedPrice(price), currency);
  const onPhone = (shares: number) => (
    <span className="hold-line show-sm">
      {sharesText(shares)}
      {stock.price !== null && ` × ${priceOf(stock.price)}`}
    </span>
  );
  return (
    <>
      <tr className="hold-row">
        <th scope="row">
          <div className="hold-stock">
            {isSplit && (
              <button
                type="button"
                className="pivot-fold"
                aria-expanded={isOpen}
                aria-label={`${symbol} by account`}
                onClick={() => onToggle(stock.id)}
              >
                <Icon name="chevronRight" size={14} />
              </button>
            )}
            <button
              type="button"
              className="hold-link"
              title={openTitle}
              onClick={(e) => onOpenStock(stock, idsOf(parts), e.currentTarget)}
            >
              <strong>{symbol}</strong>{" "}
              {isUnclear && <span className="stock-exchange">{exchange || "exchange?"}</span>}
              <StockNote stock={stock} nameOf={nameOf} />
              {onPhone(stock.shares)}
            </button>
          </div>
        </th>
        <td className="hold-account hide-sm">
          {isSplit ? `${parts.length} accounts` : parts.map(nameOf)}
        </td>
        <td className="hide-sm">{sharesText(stock.shares)}</td>
        <td className="hide-sm">{priceOf(stock.averagePrice)}</td>
        <td className="hide-sm">
          <button
            type="button"
            className="pivot-value"
            aria-haspopup="menu"
            aria-label={`Price of ${symbol}`}
            title={priceSource(stock)}
            onClick={(e) => onOpenPrice(stock, e.currentTarget)}
          >
            <CurrentPrice stock={stock} canEdit={canEdit} />
          </button>
        </td>
        <Totals sums={[{ currency, ...stock.own }]} />
      </tr>
      {isOpen &&
        parts.map((h) => (
          <tr key={h.accountId} className="is-sub">
            <th scope="row">
              <div className="hold-stock">
                <button
                  type="button"
                  className="hold-link"
                  title={openTitle}
                  onClick={(e) => onOpenStock(stock, [h.accountId], e.currentTarget)}
                >
                  {nameOf(h)}
                  {onPhone(h.shares)}
                </button>
              </div>
            </th>
            <td className="hide-sm" />
            <td className="hide-sm">{sharesText(h.shares)}</td>
            <td className="hide-sm">{priceOf(h.averagePrice)}</td>
            <td className="hide-sm">{h.price !== null && priceOf(h.price)}</td>
            <Totals sums={[{ currency, ...ownSumsOf(h) }]} />
          </tr>
        ))}
    </>
  );
}

function StockNote({ stock, nameOf }: { stock: HeldStock; nameOf: (h: Holding) => string }) {
  const gap = gapIn(stock, nameOf);
  if (gap) {
    return (
      <span className="cell-need" title={gap.text}>
        {gap.label}
      </span>
    );
  }
  return stock.name ? <span className="hold-name">{stock.name}</span> : null;
}

function CurrentPrice({ stock, canEdit }: { stock: HeldStock; canEdit: boolean }) {
  const { price, priceFrom, currency } = stock;
  const isOld = priceFrom?.what === "market" && !isDownloaded(stock);
  if (price === null) {
    return canEdit ? (
      <span className="cell-need">Add price</span>
    ) : (
      <span className="muted">—</span>
    );
  }
  const text = priceText(roundedPrice(price), currency);
  return priceFrom?.what === "trade" || isOld ? <span className="muted">{text}</span> : text;
}
