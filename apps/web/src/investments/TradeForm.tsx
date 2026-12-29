import type { Side } from "@moneymap/client/data/model";
import {
  fieldsOf,
  guessStock,
  readTrade,
  suggestedStocks,
  type TradeFields,
  type TradeProblem,
  tidyStock,
  totalOf,
  withExchangeTyped,
  withStock,
  withSymbol,
} from "@moneymap/client/investments/form";
import type { TradePatch, TradeRow } from "@moneymap/client/investments/rows";
import { MOST_SYMBOL } from "@moneymap/client/investments/rules";
import { EXCHANGES, SIDES } from "@moneymap/client/investments/stocks";
import { currencySymbol, money } from "@moneymap/client/lib/money";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ChangeHistory, HistoryButton } from "../history/ChangeHistory";
import { AccountOptions } from "../ui/AccountOptions";
import { ConfirmDelete, DeleteButton } from "../ui/ConfirmDelete";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import type { SheetContext } from "./columns";

interface Props {
  row: TradeRow;
  context: SheetContext;
  // Returns what's wrong with it.
  onSave: (patch: TradePatch) => string | undefined;
  onRemove: () => void;
  onClose: () => void;
}

const SEARCH_AFTER_MS = 250;

export function TradeForm({ row, context, onSave, onRemove, onClose }: Props) {
  const { accounts, getRows, securities, canEdit } = context;
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [problem, setProblem] = useState<TradeProblem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isShowingHistory, setIsShowingHistory] = useState(false);
  const symbols = useId();
  const exchanges = useId();
  const rows = getRows();
  const change = (patch: Partial<TradeFields>) => setFields((now) => ({ ...now, ...patch }));

  const currency = accounts.find((a) => a.id === fields.accountId)?.currency ?? row.currency;
  const prefix = currencySymbol(currency);
  const stockContext = { row, rows, securities, currency };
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
  const suggested = suggestedStocks(fields.symbol, found, stockContext);
  const guess = guessStock(fields, stockContext);
  const total = totalOf(fields);

  function changeSymbol(text: string, inputType: string | undefined) {
    // Typing TSX:TD goes past TSX:T, which can be a suggestion.
    const isChosen = !inputType || inputType === "insertReplacementText";
    const chosen = isChosen ? suggested.get(text) : undefined;
    change(chosen ? withStock(fields, chosen) : withSymbol(fields, text));
  }
  const errorOf = (field: TradeProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function submit() {
    const fail = (found: TradeProblem) => {
      setProblem(found);
      focusFirstError();
    };
    const read = readTrade(fields, stockContext);
    if ("problem" in read) return fail(read.problem);
    const error = onSave(read.patch);
    if (error) fail({ field: "account", message: error });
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
    <RecordDialog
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
            <Field label="Symbol" error={errorOf("symbol")} hint={guess.name}>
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
                    onBlur={() => change(tidyStock(fields, stockContext))}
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
            <Field label="Exchange" isOptional hint={guess.exchanges.join(" or ")}>
              {(field) => (
                <>
                  <input
                    {...field}
                    className="input"
                    list={exchanges}
                    autoComplete="off"
                    maxLength={MOST_SYMBOL}
                    placeholder={guess.exchange}
                    value={fields.exchange}
                    onChange={(e) => change(withExchangeTyped(e.target.value))}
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
    </RecordDialog>
  );
}
