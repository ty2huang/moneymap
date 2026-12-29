import type { Side } from "@moneymap/client/data/model";
import {
  blankTrade,
  fieldsOf,
  guessStock,
  readTrade,
  type StockContext,
  suggestedStocks,
  type TradeFields,
  type TradeProblem,
  tidyStock,
  totalOf,
  withExchangeTyped,
  withStock,
  withSymbol,
} from "@moneymap/client/investments/form";
import { lookupsOf, withExchange } from "@moneymap/client/investments/lookups";
import { NEW_ROW, type TradePatch, type TradeRow } from "@moneymap/client/investments/rows";
import { planFormEdit } from "@moneymap/client/investments/rules";
import { EXCHANGES, SIDES } from "@moneymap/client/investments/stocks";
import { todayISO } from "@moneymap/client/lib/dates";
import { currencySymbol, money } from "@moneymap/client/lib/money";
import { sleep } from "@moneymap/client/lib/sleep";
import { same } from "@moneymap/client/lib/words";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { accountOptions } from "../accounts/options";
import {
  saveEdits,
  useHasEditAccess,
  useHousehold,
  useHouseholdState,
  useTrades,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { DescriptionField } from "../records/DescriptionField";
import { DateField } from "../ui/DateField";
import { Fields, InputField, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Segments } from "../ui/Segments";
import type { Option } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import type { TradeData } from "./book";

const BOTH = (["buy", "sell"] satisfies Side[]).map((key) => ({ key, label: SIDES[key] }));
const SEARCH_AFTER_MS = 250;
const MOST_SUGGESTIONS = 5;

type Params = {
  id: string;
  // For a new one.
  accountId?: string;
};

export function TradeForm() {
  const params = useLocalSearchParams<Params>();
  const { trades: view } = useHousehold().views;
  const data = useTrades();
  const canEdit = useHasEditAccess();
  const records = useHouseholdState((s) => s.records.account);
  // As it was when the form opened, because someone else can change it meanwhile.
  const [row] = useState(() => {
    if (params.id !== NEW_ROW) return data.rows.find((r) => r.id === params.id);
    const accountId = usualAccount(data, params.accountId ?? view.getState().accountId);
    return accountId && blankTrade(records, todayISO(), accountId);
  });
  if (canEdit && row) return <Form row={row} data={data} />;
  return <CantEdit what="trade" id={params.id} needs="Add an investment account first." />;
}

function usualAccount({ rows, accounts }: TradeData, preferred: string | null) {
  const active = accounts.filter((a) => !a.disabledOn).map(({ id }) => id);
  if (preferred && active.includes(preferred)) return preferred;
  return rows.find(({ accountId }) => active.includes(accountId))?.accountId ?? active[0];
}

function Form({ row, data: { rows, accounts } }: { row: TradeRow; data: TradeData }) {
  const router = useRouter();
  const { client } = useHousehold();
  const { securities, finder } = lookupsOf(client);
  const isNew = Boolean(row.isNew);
  const [fields, setFields] = useState(() => fieldsOf(row));
  const [problem, setProblem] = useState<TradeProblem | null>(null);
  const change = (patch: Partial<TradeFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblem(null);
  };
  const close = () => router.back();
  const currency = accounts.find((a) => a.id === fields.accountId)?.currency ?? row.currency;
  const context = { row, rows, securities, currency };
  const guess = guessStock(fields, context);
  const total = totalOf(fields);
  const errorOf = (field: TradeProblem["field"]) =>
    problem?.field === field ? problem.message : undefined;

  function submit(): boolean {
    const read = readTrade(fields, context);
    const found = "problem" in read ? read.problem : save(read.patch);
    setProblem(found);
    return !found;
  }

  function save(typed: TradePatch): TradeProblem | null {
    const { records } = client.store.getState();
    const patch = withExchange(row, typed, rows, records.account, securities);
    const planned = planFormEdit(row, patch, records);
    if ("error" in planned) return { field: "account", message: planned.error };
    close();
    if (planned.edit) {
      void saveEdits(client, [planned.edit]).then((isSaved) => {
        if (isSaved) toast(isNew ? "Trade added" : "Trade saved");
      });
      finder.find([planned.id]);
    }
    return null;
  }

  const number = (key: "shares" | "price" | "fee") => ({
    inputMode: "decimal" as const,
    autoComplete: "off" as const,
    error: errorOf(key),
    value: fields[key],
    onChange: (text: string) => change({ [key]: text }),
  });
  return (
    <FormPage
      title={isNew ? "Add a trade" : "Edit trade"}
      submitLabel={isNew ? "Save trade" : "Save"}
      onSubmit={submit}
      onClose={close}
      summary={
        total !== null && (
          <View style={styles.total} accessible accessibilityLiveRegion="polite">
            <Txt look="label">Total</Txt>
            <Txt look="heading" isNumber color={total > 0 ? colors.success : colors.text}>
              {money(total, currency, { signed: true })}
            </Txt>
          </View>
        )
      }
    >
      <Segments options={BOTH} value={fields.side} onChange={(side) => change({ side })} />
      <Fields>
        <SymbolField
          fields={fields}
          context={context}
          name={guess.name}
          error={errorOf("symbol")}
          onChange={change}
        />
        <SelectField
          label="Exchange"
          isOptional
          hint={guess.exchanges.length ? `Could be ${guess.exchanges.join(" or ")}.` : undefined}
          options={exchangeOptions(fields.exchange, guess.exchanges)}
          text={fields.exchange || guess.exchange || "Not set"}
          value={fields.exchange}
          onChange={(exchange) => change(withExchangeTyped(exchange))}
        />
      </Fields>
      <Fields>
        <InputField label="Shares" placeholder="0" {...number("shares")} />
        <InputField
          label="Share price"
          prefix={currencySymbol(currency)}
          placeholder="0.00"
          hint="Use 0 for shares from a split."
          {...number("price")}
        />
        <InputField
          label="Fee"
          isOptional
          prefix={currencySymbol(currency)}
          placeholder="0.00"
          {...number("fee")}
        />
      </Fields>
      <Fields>
        <SelectField
          label="Account"
          error={errorOf("account")}
          options={accountOptions(accounts, { keep: [row.accountId, fields.accountId] })}
          value={fields.accountId}
          onChange={(accountId) => change({ accountId })}
        />
        <DateField
          label="Date"
          error={errorOf("date")}
          value={fields.date}
          onChange={(date) => change({ date })}
        />
        <DescriptionField
          value={fields.description}
          onChange={(description) => change({ description })}
        />
      </Fields>
    </FormPage>
  );
}

function exchangeOptions(chosen: string, likely: readonly string[]): Option[] {
  const names = [...likely];
  for (const name of [chosen, ...EXCHANGES]) {
    if (name && !names.some((known) => same(known, name))) names.push(name);
  }
  return [
    { key: "", label: "Not set" },
    ...names.map((name) => ({ key: same(name, chosen) ? chosen : name, label: name })),
  ];
}

interface SymbolProps {
  fields: TradeFields;
  context: StockContext;
  // Of the company or fund. Empty if it's not known.
  name: string;
  error: string | undefined;
  onChange: (patch: Partial<TradeFields>) => void;
}

function SymbolField({ fields, context, name, error, onChange }: SymbolProps) {
  const { row, securities } = context;
  const [isTyping, setIsTyping] = useState(false);
  const { symbol } = fields;
  const { data: found = [] } = useQuery({
    queryKey: ["securities", symbol],
    // A newer key aborts this one, so only what's typed before a pause is looked up.
    queryFn: async ({ signal }) => {
      await sleep(SEARCH_AFTER_MS, signal);
      return securities.search(symbol);
    },
    enabled: symbol.trim() !== "" && symbol !== row.symbol,
    placeholderData: (before) => before,
    networkMode: "always",
    retry: false,
  });
  const text = symbol.trim().toLowerCase();
  const suggestions =
    isTyping && text
      ? [...suggestedStocks(symbol, found, context)]
          .filter(([key, x]) => `${key} ${x.name}`.toLowerCase().includes(text))
          .slice(0, MOST_SUGGESTIONS)
      : [];
  return (
    <InputField
      label="Symbol"
      placeholder="Symbol or name"
      hint={isTyping ? undefined : name}
      error={error}
      autoFocus={Boolean(row.isNew)}
      autoComplete="off"
      autoCorrect={false}
      autoCapitalize="characters"
      value={symbol}
      onChange={(typed) => {
        setIsTyping(true);
        onChange(withSymbol(fields, typed));
      }}
      onEndEditing={() => {
        setIsTyping(false);
        onChange(tidyStock(fields, context));
      }}
    >
      {suggestions.length > 0 && (
        <View style={styles.suggestions}>
          {suggestions.map(([key, stock]) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
              onPress={() => {
                setIsTyping(false);
                onChange(withStock(fields, stock));
              }}
            >
              <Txt look="strong" numberOfLines={1} style={styles.suggested}>
                {stock.name || stock.symbol}
              </Txt>
              <Txt look="small">{key}</Txt>
            </Pressable>
          ))}
        </View>
      )}
    </InputField>
  );
}

const styles = StyleSheet.create({
  total: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 },
  suggestions: { gap: 6, marginTop: 8 },
  suggestion: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.surface3,
  },
  suggested: { flex: 1, fontSize: 15 },
  pressed: { backgroundColor: colors.borderStrong },
});
