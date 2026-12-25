import type { Side } from "@moneymap/client/data/model";
import { centsText, currencySymbol, money, parseMoney } from "@moneymap/client/lib/money";
import { e8Text, parseE8 } from "@moneymap/client/lib/shares";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ChangeHistory, HistoryButton } from "../history/ChangeHistory";
import { AccountOptions } from "../ui/AccountOptions";
import { ConfirmDelete, DeleteButton } from "../ui/ConfirmDelete";
import { DateInput } from "../ui/DateInput";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { EXCHANGES, inOrder, notASymbol, type SheetContext, SIDES, stocksIn } from "./columns";
import { cashChange, type Stock, stockKey, type TradePatch, type TradeRow } from "./rows";
import { MOST_SYMBOL } from "./rules";

interface Props {
  row: TradeRow;
  context: SheetContext;
  // Returns what's wrong with it.
  onSave: (patch: TradePatch) => string | undefined;
  onRemove: () => void;
  onClose: () => void;
}

const SEARCH_AFTER_MS = 250;

type Problem = {
  field: "symbol" | "shares" | "price" | "fee" | "date" | "account";
  message: string;
};

export function TradeForm({ row, context, onSave, onRemove, onClose }: Props) {
  const { accounts, getRows, securities, canEdit } = context;
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState({
    side: row.side,
    symbol: row.symbol,
    exchange: row.exchange,
    isExchangeTyped: false,
    shares: row.shares === null ? "" : e8Text(row.shares),
    price: row.price === null ? "" : e8Text(row.price, 2),
    fee: row.fee ? centsText(row.fee) : "",
    date: row.date,
    accountId: row.accountId,
    description: row.description,
  });
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isShowingHistory, setIsShowingHistory] = useState(false);
  const symbols = useId();
  const exchanges = useId();
  const rows = getRows();
  const stocks = stocksIn(rows);
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));

  const currency = accounts.find((a) => a.id === fields.accountId)?.currency ?? row.currency;
  const prefix = currencySymbol(currency);
  const { data: found = [] } = useQuery({
    queryKey: ["securities", fields.symbol],
    // A newer key aborts this one, so only what's typed before a pause is looked up.
    queryFn: async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, SEARCH_AFTER_MS));
      signal.throwIfAborted();
      return securities.search(fields.symbol);
    },
    enabled: canEdit && fields.symbol.trim() !== "" && fields.symbol !== row.symbol,
    placeholderData: (before) => before,
    networkMode: "always",
    retry: false,
  });
  const suggested = new Map(
    [
      ...stocks.map((x) => ({ ...x, name: securities.nameOf(x) })),
      ...inOrder(found, fields.symbol, currency),
    ].map((x) => [stockKey(x), x]),
  );
  const typedStock = readFields();
  const exchangeGuess = typedStock ? securities.exchangeFor(typedStock.symbol, currency, rows) : "";
  const name = typedStock
    ? securities.nameOf({ ...typedStock, exchange: typedStock.exchange || exchangeGuess })
    : "";
  const isUnclear = typedStock && !typedStock.exchange && !exchangeGuess;
  const listings = isUnclear ? securities.listingsOf(typedStock.symbol) : [];

  function changeSymbol(text: string, inputType: string | undefined) {
    // Typing TSX:TD goes past TSX:T, which can be a suggestion.
    const isChosen = !inputType || inputType === "insertReplacementText";
    const chosen = isChosen ? suggested.get(text) : undefined;
    const symbol = chosen ? chosen.symbol : text;
    if (chosen?.exchange) {
      change({ symbol, exchange: chosen.exchange, isExchangeTyped: false });
    } else change({ symbol, ...(!fields.isExchangeTyped && { exchange: "" }) });
  }
  function finishSymbol() {
    const stock = readFields();
    if (!stock) return;
    const isSame = stock.exchange === fields.exchange.trim().toUpperCase();
    change({ ...stock, isExchangeTyped: fields.isExchangeTyped && isSame });
  }
  // An exchange that's typed in the symbol field counts before one in its own field.
  function readFields(): Stock | null {
    const exchange = fields.exchange.trim().toUpperCase();
    if (row.symbol && fields.symbol === row.symbol) return { symbol: row.symbol, exchange };
    const stock = securities.read(fields.symbol, currency, stocks);
    return stock && { symbol: stock.symbol, exchange: stock.exchange || exchange };
  }
  const shares = parseE8(fields.shares);
  const price = parseE8(fields.price);
  const fee = fields.fee.trim() ? parseMoney(fields.fee) : { cents: 0 };
  const total = cashChange({
    side: fields.side,
    shares: shares?.size ?? null,
    price: price?.size ?? null,
    fee: Math.abs(fee?.cents ?? 0),
  });
  const errorOf = (field: Problem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function submit() {
    const fail = (field: Problem["field"], message: string) => {
      setProblem({ field, message });
      focusFirstError();
    };
    if (!fields.symbol.trim()) return fail("symbol", "Enter a symbol.");
    const stock = readFields();
    if (!stock) return fail("symbol", notASymbol(fields.symbol.trim()));
    if (!shares?.size) return fail("shares", "Enter how many shares.");
    if (!price || price.isNegative) return fail("price", "Enter a price. Use 0 for a split.");
    if (!fee) return fail("fee", "Enter an amount, or leave it empty.");
    if (!fields.date) return fail("date", "Choose a date.");
    const error = onSave({
      side: fields.side,
      ...stock,
      shares: shares.size,
      price: price.size,
      fee: Math.abs(fee.cents),
      date: fields.date,
      accountId: fields.accountId,
      description: fields.description.trim(),
    });
    if (error) fail("account", error);
  }

  if (isShowingHistory) {
    return (
      <ChangeHistory
        id={row.id}
        name={`${SIDES[row.side]} ${row.symbol}`}
        onClose={() => setIsShowingHistory(false)}
      />
    );
  }
  if (isDeleting) {
    return (
      <ConfirmDelete
        title="Delete this trade?"
        onDelete={onRemove}
        onClose={() => setIsDeleting(false)}
      >
        It will be removed for everyone in the household, and your holdings will change to match.
      </ConfirmDelete>
    );
  }

  const textField = (
    label: string,
    key: "shares" | "price" | "fee",
    placeholder: string,
    options: { prefix?: string; hint?: string; isOptional?: boolean } = {},
  ) => (
    <Field label={label} error={errorOf(key)} {...options}>
      {(field) => (
        <input
          {...field}
          className="input"
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          value={fields[key]}
          onChange={(e) => change({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <Dialog
      title={isNew ? "Add trade" : canEdit ? "Edit trade" : "Trade"}
      size="sm"
      submitLabel={canEdit ? (isNew ? "Add trade" : "Save") : undefined}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="form-stack">
        <fieldset className="plain-fieldset form-stack" disabled={!canEdit}>
          <div className="segmented" role="radiogroup" aria-label="Type">
            {(["buy", "sell"] satisfies Side[]).map((side) => (
              <label key={side}>
                <input
                  type="radio"
                  name="side"
                  checked={fields.side === side}
                  onChange={() => change({ side })}
                />
                <span>{SIDES[side]}</span>
              </label>
            ))}
          </div>
          <div className="form-pair">
            <Field label="Symbol" error={errorOf("symbol")} hint={name}>
              {(field) => (
                <>
                  <input
                    {...field}
                    className="input"
                    list={symbols}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="Symbol or name"
                    value={fields.symbol}
                    onChange={(e) =>
                      changeSymbol(e.target.value, (e.nativeEvent as InputEvent).inputType)
                    }
                    onBlur={finishSymbol}
                  />
                  <datalist id={symbols}>
                    {[...suggested].map(([key, x]) => (
                      <option key={key} value={key}>
                        {x.name || x.symbol}
                      </option>
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            <Field label="Exchange" isOptional hint={listings.map((x) => x.exchange).join(" or ")}>
              {(field) => (
                <>
                  <input
                    {...field}
                    className="input"
                    list={exchanges}
                    autoComplete="off"
                    maxLength={MOST_SYMBOL}
                    placeholder={exchangeGuess}
                    value={fields.exchange}
                    onChange={(e) =>
                      change({ exchange: e.target.value, isExchangeTyped: e.target.value !== "" })
                    }
                  />
                  <datalist id={exchanges}>
                    {EXCHANGES.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
          </div>
          <div className="form-pair">
            {textField("Shares", "shares", "0")}
            {textField("Share price", "price", "0.00", {
              prefix,
              hint: "Use 0 for shares from a split.",
            })}
          </div>
          {textField("Fee", "fee", "0.00", { prefix, isOptional: true })}
          {total !== null && (
            <div className="form-total" role="status">
              <span>Total</span>
              <strong className={total > 0 ? "is-in" : ""}>
                {money(total, currency, { signed: true })}
              </strong>
            </div>
          )}
          <Field label="Date" error={errorOf("date")}>
            {(field) => (
              <DateInput field={field} value={fields.date} onChange={(date) => change({ date })} />
            )}
          </Field>
          <Field label="Account" error={errorOf("account")}>
            {(field) => (
              <select
                {...field}
                className="select"
                value={fields.accountId}
                onChange={(e) => change({ accountId: e.target.value })}
              >
                <AccountOptions accounts={accounts} keep={[row.accountId, fields.accountId]} />
              </select>
            )}
          </Field>
          <Field label="Description" isOptional>
            {(field) => (
              <input
                {...field}
                className="input"
                autoComplete="off"
                maxLength={5000}
                value={fields.description}
                onChange={(e) => change({ description: e.target.value })}
              />
            )}
          </Field>
        </fieldset>
        {!isNew && (
          <div className="form-extra">
            <HistoryButton onClick={() => setIsShowingHistory(true)} />
            {canEdit && <DeleteButton onClick={() => setIsDeleting(true)} />}
          </div>
        )}
      </div>
    </Dialog>
  );
}
