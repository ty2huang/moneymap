import type { Account } from "@moneymap/client/data/model";
import type { Holding } from "@moneymap/client/data/reports";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { priceText, roundedPrice, sharesText } from "@moneymap/client/lib/shares";
import { Delta } from "../ui/Delta";
import { Icon } from "../ui/Icon";
import {
  byStock,
  type HeldStock,
  isDownloaded,
  knownSums,
  type Position,
  type Sums,
  sumsOf,
} from "./positions";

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
  const section = (label: string, list: Position[]) =>
    list.length > 0 && (
      <>
        {short.length > 0 && (
          <SumRow className="is-section" label={label} list={list} home={home} />
        )}
        {byStock(list).map((stock) => (
          <StockRows key={stock.id} stock={stock} home={home} {...rows} />
        ))}
      </>
    );
  return (
    <div className="pivot-scroll">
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
          <SumRow
            label={long.length && short.length ? "Net total" : "Total"}
            list={positions}
            home={home}
          />
        </tfoot>
      </table>
    </div>
  );
}

interface SumRowProps {
  label: string;
  list: readonly Position[];
  home: Currency;
  className?: string;
}

const SumRow = ({ label, list, home, className }: SumRowProps) => (
  <tr className={className}>
    <th scope="row">{label}</th>
    <td className="hide-sm" colSpan={4} />
    <Totals sums={knownSums(list)} home={home} />
  </tr>
);

const Totals = ({ sums: { value, gain, cost }, home }: { sums: Sums; home: Currency }) => (
  <>
    <td className="is-total" title={value === null ? undefined : money(value, home)}>
      {value === null ? "—" : money(value, home, { whole: true })}
    </td>
    <td className="is-total">
      <Delta cents={gain} of={cost} currency={home} />
    </td>
  </>
);

type StockRowsProps = Omit<Props, "positions"> & { stock: HeldStock };

function StockRows(props: StockRowsProps) {
  const { stock, accounts, home, canEdit, closed, onToggle, onOpenStock, onOpenPrice } = props;
  const { symbol, exchange, name, currency, parts, isUnclear } = stock;
  const nameOf = ({ accountId }: Holding) => accounts.get(accountId)?.name ?? "";
  const isSplit = parts.length > 1;
  const isOpen = isSplit && !closed.has(stock.id);
  const idsOf = (list: readonly Holding[]) => list.map((h) => h.accountId);
  const openTitle = `${[symbol, exchange || "exchange unknown", name].filter(Boolean).join(" · ")}. See its trades`;
  const average = (price: number | null) =>
    price === null ? "—" : priceText(roundedPrice(price), currency);
  const onPhone = (shares: number) => (
    <span className="hold-line show-sm">
      {sharesText(shares)}
      {stock.price !== null && ` × ${priceText(stock.price, currency)}`}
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
        <td className="hide-sm">{average(stock.averagePrice)}</td>
        <td className="hide-sm">
          <button
            type="button"
            className="pivot-value"
            aria-haspopup="menu"
            aria-label={`Price of ${symbol}`}
            title={priceTitle(stock)}
            onClick={(e) => onOpenPrice(stock, e.currentTarget)}
          >
            <CurrentPrice stock={stock} canEdit={canEdit} />
          </button>
        </td>
        <Totals sums={stock} home={home} />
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
            <td className="hide-sm">{average(h.averagePrice)}</td>
            <td className="hide-sm">{h.price !== null && priceText(h.price, currency)}</td>
            <Totals sums={sumsOf(h)} home={home} />
          </tr>
        ))}
    </>
  );
}

function StockNote({ stock, nameOf }: { stock: HeldStock; nameOf: (h: Holding) => string }) {
  const missing = stock.parts.filter((h) => h.isMissingTrades).map(nameOf);
  if (missing.length) {
    return (
      <span
        className="cell-need"
        title={`${missing.join(" and ")} can’t sell shares short, so more was sold than its trades show it had.`}
      >
        Missing a purchase?
      </span>
    );
  }
  if (stock.averagePrice === null) {
    return (
      <span className="cell-need" title="One of its trades has no share price.">
        Missing a price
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
  const text = priceText(price, currency);
  return priceFrom?.what === "trade" || isOld ? <span className="muted">{text}</span> : text;
}

function priceTitle(stock: HeldStock): string {
  const { priceFrom } = stock;
  if (!priceFrom) return "There’s no price yet.";
  const day = fmtDate(priceFrom.date);
  if (priceFrom.what === "typed") return `Typed in for ${day}.`;
  if (priceFrom.what === "trade") {
    return `No current price. This is from the last trade, on ${day}.`;
  }
  return isDownloaded(stock)
    ? `From Yahoo Finance, for ${day}.`
    : `No current price. This is from Yahoo Finance, for ${day}.`;
}
