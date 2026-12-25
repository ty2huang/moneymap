import { groupOf } from "@moneymap/client/data/accounts";
import type { Account, Side } from "@moneymap/client/data/model";
import type { Security } from "@moneymap/client/data/securities";
import { type Currency, centsText, money, parseMoney } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import { E8, e8Text, parseE8, priceFor, priceText, sharesText } from "@moneymap/client/lib/shares";
import { same } from "@moneymap/client/lib/words";
import { accountOptions, Clipped, dateColumn, Ghost, Need, parseAccount } from "../sheet/cells";
import type { Column, NamedFilter } from "../sheet/types";
import {
  cashChange,
  isComplete,
  isSplit,
  type Stock,
  stockKey,
  type TradePatch,
  type TradeRow,
} from "./rows";
import { isAtHome, type SecurityList } from "./SecurityList";

export const SIDES: Record<Side, string> = { buy: "Buy", sell: "Sell" };
const SIDE_LIST: Side[] = ["buy", "sell"];
// The home server finds prices for shares on these, and on a few more in the US.
export const EXCHANGES = ["TSX", "TSXV", "NYSE", "NASDAQ", "NYSE Arca", "Cboe Canada", "CSE"];

export interface SheetContext {
  // Investment accounts only.
  accounts: Account[];
  accountName: (id: string) => string;
  getRows: () => readonly TradeRow[];
  securities: SecurityList;
  home: Currency;
  canEdit: boolean;
}

type TradeColumn = Column<TradeRow, TradePatch>;

// Each stock traded before, the latest first.
export function stocksIn(rows: readonly TradeRow[]): Stock[] {
  const latest = new Map<string, TradeRow>();
  for (const row of rows) {
    if (!row.symbol) continue;
    const key = stockKey(row);
    const was = latest.get(key);
    if (!was || row.date > was.date) latest.set(key, row);
  }
  return [...latest.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

const about = ({ exchange, name }: Security) => [exchange, name].filter(Boolean).join(" · ");

// The listing that fits the account's currency comes before the same symbol elsewhere. The rest is as it was found.
export function inOrder(found: readonly Security[], text: string, currency: Currency): Security[] {
  const isBest = (x: Security) => same(x.symbol, text) && isAtHome(x, currency);
  return [...found.filter(isBest), ...found.filter((x) => !isBest(x))];
}

// What the number filters compare.
const inHundredths = (e8: number | null) => (e8 === null ? null : (e8 * 100) / E8);

export const Amount = ({ row }: { row: TradeRow }) => {
  const cents = cashChange(row);
  if (cents === null) return null;
  if (isSplit(row) && !row.fee) return <span className="muted">No cost</span>;
  return (
    <span className={cents > 0 ? "is-in" : ""}>{money(cents, row.currency, { signed: true })}</span>
  );
};

const StockName = ({ row, canEdit }: { row: TradeRow; canEdit: boolean }) => {
  const { symbol, exchange, name, isUnclear } = row;
  const title = [symbol, exchange || "exchange unknown", name].filter(Boolean).join(" · ");
  const help = `. To set it, type TSX:${symbol}, NYSE:${symbol} or NASDAQ:${symbol}.`;
  return (
    <span className="cell-symbol" title={exchange || !canEdit ? title : title + help}>
      <strong>{symbol}</strong>{" "}
      {isUnclear && <span className="stock-exchange">{exchange || "exchange?"}</span>} {name}
    </span>
  );
};

export const notASymbol = (text: string) =>
  `“${text}” isn’t a symbol. Use one such as XEQT or SHOP.`;

export const stockLabel = ({ symbol, exchange, isUnclear }: TradeRow) =>
  isUnclear ? `${symbol} ${exchange || "(exchange?)"}` : symbol;

export function tradeColumns(context: SheetContext): TradeColumn[] {
  const { accounts, accountName, getRows, securities, canEdit } = context;
  const stocksOf = remember(stocksIn);
  const stocks = () => stocksOf(getRows());
  const optionOf = (x: Security) => ({
    label: x.symbol,
    meta: about(x),
    also: `${x.name} ${stockKey(x)}`,
    patch: { symbol: x.symbol, exchange: x.exchange },
  });
  const inAccount = (accountId: string): TradePatch => ({ accountId });
  return [
    dateColumn<TradeRow>(),
    {
      key: "side",
      label: "Type",
      width: 74,
      render: (row) => (row.isNew ? <Ghost text={SIDES[row.side]} /> : SIDES[row.side]),
      text: (row) => SIDES[row.side],
      options: (row) =>
        SIDE_LIST.map((side) => ({
          label: SIDES[side],
          patch: { side },
          isCurrent: row.side === side,
        })),
      parse(text) {
        const side = SIDE_LIST.find((x) => same(SIDES[x], text) || same(`${SIDES[x]}s`, text));
        const past = same(text, "bought") ? "buy" : same(text, "sold") ? "sell" : side;
        return past
          ? { patch: { side: past } }
          : { error: `“${text}” isn’t a type. Use Buy or Sell.` };
      },
      clear: () => null,
      required: "Every trade is either a buy or a sell.",
      filter: { item: (row) => ({ key: row.side, label: SIDES[row.side] }) },
      sortBy: (row) => SIDES[row.side],
    },
    {
      key: "symbol",
      label: "Symbol",
      width: 132,
      isFree: true,
      help: (
        <span className="tip-row">
          Type a symbol or a name to search. If a stock is listed in more than one place, you can
          type where too, such as <strong>TSX:T</strong> or <strong>NYSE:T</strong>.
        </span>
      ),
      render(row) {
        if (row.isNew) return <Ghost text="New trade" />;
        return row.symbol ? <StockName row={row} canEdit={canEdit} /> : <Need text="Add symbol" />;
      },
      // With the exchange, because the symbol alone can be another stock in the account that it's pasted into.
      text: stockKey,
      options: () => stocks().map((x) => optionOf({ ...x, name: securities.nameOf(x) })),
      async search(text, { currency }) {
        const own = new Set(stocks().map(stockKey));
        const found = (await securities.search(text)).filter((x) => !own.has(stockKey(x)));
        return inOrder(found, text, currency).map(optionOf);
      },
      parse(text, { currency }) {
        const stock = securities.read(text, currency, stocks());
        return stock ? { patch: stock } : { error: notASymbol(text) };
      },
      clear: () => ({ symbol: "", exchange: "" }),
      filter: {
        item: (row) => (row.symbol ? { key: stockKey(row), label: stockLabel(row) } : null),
      },
      sortBy: (row) => `${row.symbol} ${row.exchange}`.trim(),
    },
    {
      key: "shares",
      label: "Shares",
      width: 88,
      isNumeric: true,
      render(row) {
        if (row.isNew) return <Ghost text="0" />;
        return row.shares === null ? <Need text="Add shares" /> : sharesText(row.shares);
      },
      text: (row) => (row.shares === null ? "" : e8Text(row.shares)),
      parse(text, _, { given }) {
        const read = parseE8(text);
        if (!read) return { error: `“${text}” isn’t a number of shares.` };
        if (!read.size) return { error: "Enter a number other than zero." };
        const isSale = read.isNegative && !given.includes("side");
        return { patch: { shares: read.size, ...(isSale && { side: "sell" }) } };
      },
      clear: () => ({ shares: null }),
      filter: { cents: (row) => inHundredths(row.shares) },
      sortBy: (row) => row.shares,
    },
    {
      key: "price",
      label: "Share price",
      width: 126,
      isNumeric: true,
      help: (
        <>
          <span className="tip-row">For one share, in the account’s currency.</span>
          <span className="tip-row">
            For a split or a stock dividend, buy the shares you got at a price of <strong>0</strong>
            . After a split 4 for 1, 10 shares become 40, so buy 30.
          </span>
        </>
      ),
      render(row) {
        if (row.isNew) return <Ghost text="0.00" />;
        if (row.price === null) return <Need text="Add price" />;
        return isSplit(row) ? (
          <span className="muted">Split</span>
        ) : (
          priceText(row.price, row.currency)
        );
      },
      text: (row) => (row.price === null ? "" : e8Text(row.price, 2)),
      parse(text) {
        const price = parseE8(text);
        return price && !price.isNegative
          ? { patch: { price: price.size } }
          : { error: `“${text}” isn’t a price.` };
      },
      clear: () => ({ price: null }),
      filter: { cents: (row) => inHundredths(row.price) },
      sortBy: (row) => row.price,
    },
    {
      key: "fee",
      label: "Fee",
      width: 78,
      isNumeric: true,
      isHighFirst: true,
      render: (row) => (row.fee ? money(row.fee, row.currency) : null),
      text: (row) => (row.fee ? centsText(row.fee) : ""),
      parse(text) {
        const cents = parseMoney(text)?.cents;
        return cents === undefined
          ? { error: `“${text}” isn’t an amount.` }
          : { patch: { fee: Math.abs(cents) } };
      },
      clear: () => ({ fee: 0 }),
      cents: (row) => ({ cents: row.fee, currency: row.currency }),
      filter: { cents: (row) => row.fee },
      sortBy: (row) => row.fee || null,
    },
    {
      key: "amount",
      label: "Total",
      width: 122,
      isNumeric: true,
      help: (
        <>
          <span className="tip-row">
            Shares × share price, with the fee. Purchases show as <strong>−</strong> and sales as{" "}
            <strong>+</strong>.
          </span>
          <span className="tip-row">You can type the total instead of the share price.</span>
        </>
      ),
      render: (row) => (row.isNew ? null : <Amount row={row} />),
      text(row) {
        const cents = cashChange(row);
        return cents === null ? "" : centsText(cents);
      },
      parse(text, row, { given }) {
        if (given.includes("price")) return { patch: {} };
        const cents = parseMoney(text)?.cents;
        if (cents === undefined) return { error: `“${text}” isn’t an amount.` };
        if (!row.shares) return { error: "Enter the shares first." };
        const traded = Math.abs(cents) + (row.side === "buy" ? -row.fee : row.fee);
        if (traded < 0) return { error: "That’s less than the fee." };
        return { patch: { price: priceFor(traded, row.shares) } };
      },
      clear: (_, { given }) => (given.includes("price") ? {} : { price: null }),
      cents(row) {
        const cents = cashChange(row);
        return cents === null ? null : { cents, currency: row.currency };
      },
      filter: { cents: cashChange },
      sortBy: cashChange,
    },
    {
      key: "account",
      label: "Account",
      width: 140,
      none: "Add an investment account first.",
      render(row) {
        const name = accountName(row.accountId);
        return row.isNew ? <Ghost text={name} /> : <Clipped text={name} />;
      },
      text: (row) => accountName(row.accountId),
      options: (row) => accountOptions(accounts, row.accountId, inAccount),
      parse: (text) => parseAccount(accounts, text, inAccount),
      clear: () => null,
      required: "A trade needs an account.",
      filter: {
        item: (row) => ({ key: row.accountId, label: accountName(row.accountId) }),
        nameOf: accountName,
      },
      sortBy: (row) => accountName(row.accountId),
    },
    {
      key: "description",
      label: "Description",
      width: 110,
      isFlexible: true,
      render: (row) => <Clipped text={row.description} />,
      text: (row) => row.description,
      parse: (text) => ({ patch: { description: text } }),
      clear: () => ({ description: "" }),
      filter: { text: (row) => row.description },
      sortBy: (row) => row.description,
    },
  ];
}

// For opening this page from an account's amounts in a report, with only the trades in them.
export function reportFilters(accountName: SheetContext["accountName"]): NamedFilter<TradeRow>[] {
  const inAccount = (isIn: (row: TradeRow) => boolean) => ({
    keysOf: (row: TradeRow) => (isComplete(row) && isIn(row) ? [row.accountId] : []),
    nameOf: accountName,
  });
  return [
    { key: "feePayer", label: "Fee paid from", filter: inAccount(({ fee }) => fee !== 0) },
    {
      key: "tradedIn",
      label: "Bought or sold in",
      filter: inAccount((row) => Boolean(cashChange(row))),
    },
  ];
}

export const isInvesting = (account: Account) => groupOf(account) === "investment";
