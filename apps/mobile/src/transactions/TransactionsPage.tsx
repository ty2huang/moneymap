import { startFor } from "@moneymap/client/data/startDate";
import { dayText } from "@moneymap/client/lib/dates";
import { money, sumTexts } from "@moneymap/client/lib/money";
import { iconNamed } from "@moneymap/client/look/icons";
import {
  type LinkState,
  linkStateOf,
  signedCents,
  type TransactionRow,
} from "@moneymap/client/transactions/rows";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useRouter } from "expo-router";
import { useDeferredValue, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import {
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
  useSettings,
  useToday,
} from "../household/household";
import { AddButton } from "../ui/AddButton";
import { Button, TextLink } from "../ui/Button";
import { Empty, Tile } from "../ui/Card";
import { Icon } from "../ui/Icon";
import { PageHeader } from "../ui/Page";
import { Chooser, SearchBox } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { card, colors, GAP } from "../ui/theme";
import type { TransactionData } from "./book";
import { accountOptions, categoryOptions } from "./options";
import {
  ALL,
  itemsOf,
  type ListItem,
  type View as ListState,
  NO_CATEGORY,
  periodOf,
  periodOptions,
  START,
  shownIn,
  stillThere,
  wholeView,
} from "./view";

export function TransactionsPage() {
  const router = useRouter();
  const { book, view } = useHousehold();
  const data = useHouseholdState(book);
  const startFrom = startFor(useSettings(), "transactions");
  const chosen = useStore(view);
  const state = useMemo(() => stillThere(chosen, data, startFrom), [chosen, data, startFrom]);
  // Typing stays quick while the list catches up.
  const filter = useDeferredValue(state);
  const canEdit = useCanEdit();
  const today = useToday();
  const shown = useMemo(
    () => shownIn(data, filter, startFrom, today),
    [data, filter, startFrom, today],
  );
  const items = useMemo(() => itemsOf(shown), [shown]);
  const [toTopOnFilter] = useState(() => (list: FlashListRef<ListItem> | null) => {
    if (!list) return;
    return view.subscribe(() => list.scrollToOffset({ offset: 0, animated: false }));
  });
  const canAdd = canEdit && data.accounts.some((a) => !a.disabledOn);
  const add = () => router.navigate("/transaction/new");
  return (
    <View style={styles.page}>
      <PageHeader
        title="Transactions"
        action={canAdd && <AddButton what="transaction" onPress={add} />}
      />
      {data.accounts.length ? (
        <>
          <View style={styles.search}>
            <SearchBox
              label="Search transactions"
              value={state.q}
              onChange={(q) => view.setState({ q })}
            />
          </View>
          <Filters data={data} state={state} startFrom={startFrom} today={today} />
          <FlashList
            ref={toTopOnFilter}
            data={items}
            // Otherwise a new transaction at the top is out of sight, above what was there.
            maintainVisibleContentPosition={{ disabled: true }}
            keyExtractor={({ key }) => key}
            getItemType={({ is }) => is}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.list}
            ListHeaderComponent={<Totals rows={shown} />}
            ListEmptyComponent={
              <Nothing hasAny={data.rows.length > 0} canAdd={canAdd} onAdd={add} />
            }
            renderItem={({ item }) =>
              item.is === "day" ? (
                <Txt look="label" style={styles.day} accessibilityRole="header">
                  {dayText(item.date)}
                </Txt>
              ) : (
                <Row
                  row={item.row}
                  data={data}
                  isFirst={item.isFirst}
                  isLast={item.isLast}
                  onOpen={() =>
                    router.navigate({ pathname: "/transaction/[id]", params: { id: item.row.id } })
                  }
                />
              )
            }
          />
        </>
      ) : (
        <View style={styles.empty}>
          <Empty
            icon="wallet"
            title="Add an account first"
            text="Every transaction belongs to an account, such as a chequing account or a credit card."
          >
            {canEdit && (
              <Button label="Add an account" onPress={() => router.navigate("/account/new")} />
            )}
          </Empty>
        </View>
      )}
    </View>
  );
}

function Totals({ rows }: { rows: readonly TransactionRow[] }) {
  const home = useHomeCurrency();
  const sum = (cents: (row: TransactionRow) => number) =>
    sumTexts(
      rows.map((row) => ({ cents: cents(row), currency: row.currency })),
      home,
    );
  const totals = [
    ["Income", sum((row) => (row.type === "income" ? (row.amount ?? 0) : 0))],
    ["Expenses", sum((row) => (row.type === "expense" ? (row.amount ?? 0) : 0))],
    ["Owed back", sum((row) => row.owed)],
  ] as const;
  return (
    <View style={[card, styles.totals]}>
      {totals.map(([label, sums]) => (
        <View key={label} style={styles.total} accessible>
          <Txt look="small">{label}</Txt>
          {sums.map((text) => (
            <Txt key={text} look="strong" isNumber numberOfLines={1} adjustsFontSizeToFit>
              {text}
            </Txt>
          ))}
        </View>
      ))}
    </View>
  );
}

interface FiltersProps {
  data: TransactionData;
  state: ListState;
  startFrom: string | null;
  today: string;
}

function Filters({ data, state, startFrom, today }: FiltersProps) {
  const { view } = useHousehold();
  const [open, setOpen] = useState<"period" | "category" | "account" | null>(null);
  const { rows, categories, accounts, accountName } = data;
  const { accountId, categoryId } = state;
  const period = periodOf(state, startFrom);
  const periods = periodOptions(rows, startFrom, today);
  const categoryName =
    categoryId === NO_CATEGORY ? "No category" : (categories.get(categoryId)?.name ?? "Category");
  const isFiltered = Boolean(state.q || accountId || categoryId || state.period);
  const chooser = { onClose: () => setOpen(null) };
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.chips}
      >
        <Chip
          label={periods.find(({ key }) => key === period)?.label ?? period}
          what="Dates"
          isOn={period !== ALL && period !== START}
          onPress={() => setOpen("period")}
        />
        <Chip
          label={accountId ? accountName(accountId) : "Account"}
          what="Account"
          isOn={accountId !== null}
          onPress={() => setOpen("account")}
        />
        <Chip
          label={categoryId ? categoryName : "Category"}
          what="Category"
          isOn={categoryId !== null}
          onPress={() => setOpen("category")}
        />
        {isFiltered && (
          <View style={styles.clear}>
            <TextLink label="Clear" onPress={() => view.setState(wholeView)} />
          </View>
        )}
      </ScrollView>
      {open === "period" && (
        <Chooser
          {...chooser}
          title="Dates"
          options={periods}
          chosen={period}
          onChoose={(key) => view.setState({ period: key })}
        />
      )}
      {open === "account" && (
        <Chooser<string | null>
          {...chooser}
          title="Account"
          options={[
            { key: null, label: "All accounts" },
            ...accountOptions(accounts, { withDisabled: true }),
          ]}
          chosen={accountId}
          onChoose={(key) => view.setState({ accountId: key })}
        />
      )}
      {open === "category" && (
        <Chooser<string | null>
          {...chooser}
          title="Category"
          options={[
            { key: null, label: "All categories" },
            { key: NO_CATEGORY, label: "No category" },
            ...categoryOptions(categories, "expense", categoryId, "Expenses"),
            ...categoryOptions(categories, "income", categoryId, "Income"),
          ]}
          chosen={categoryId}
          onChoose={(key) => view.setState({ categoryId: key })}
        />
      )}
    </View>
  );
}

interface ChipProps {
  label: string;
  what: string;
  isOn: boolean;
  onPress: () => void;
}

const Chip = ({ label, what, isOn, onPress }: ChipProps) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={`${what}: ${label}`}
    hitSlop={4}
    style={({ pressed }) => [styles.chip, isOn && styles.chipOn, pressed && styles.pressed]}
    onPress={onPress}
  >
    <Txt
      look="label"
      color={isOn ? colors.accentPressed : colors.text2}
      numberOfLines={1}
      style={styles.chipText}
    >
      {label}
    </Txt>
    <Icon name="chevronDown" size={15} color={isOn ? colors.accentPressed : colors.text3} />
  </Pressable>
);

interface RowProps {
  row: TransactionRow;
  data: TransactionData;
  isFirst: boolean;
  isLast: boolean;
  onOpen: () => void;
}

function Row({ row, data: { categories, accountName }, isFirst, isLast, onOpen }: RowProps) {
  const category = categories.categoryOf(row.categoryId);
  const name = categories.get(row.categoryId)?.name ?? "Uncategorized";
  const link = linkStateOf(row);
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.row,
        isFirst && styles.first,
        isLast && styles.last,
        pressed && styles.pressed,
      ]}
      onPress={onOpen}
    >
      <Tile icon={category ? iconNamed(category.icon) : "tag"} />
      <View style={styles.rowText}>
        <Txt look="strong" numberOfLines={1}>
          {row.payee || "No name"}
        </Txt>
        <Txt look="small" numberOfLines={1}>
          {name} · {accountName(row.accountId)}
        </Txt>
        {link && <LinkPill state={link} row={row} />}
      </View>
      <Txt
        look="strong"
        isNumber
        color={
          row.amount === null
            ? colors.warning
            : row.type === "income"
              ? colors.success
              : colors.text
        }
      >
        {row.amount === null
          ? "No amount"
          : money(signedCents(row) ?? 0, row.currency, { signed: true })}
      </Txt>
    </Pressable>
  );
}

function pillOf(state: LinkState, { currency }: TransactionRow) {
  switch (state.is) {
    case "owed":
      return {
        parts: [money(state.owed, currency), state.isPartlyPaid ? "left" : "owed back"],
        ink: colors.warning,
        back: colors.warningSoft,
      };
    case "paidBack":
      return { parts: ["Paid back"], ink: colors.success, back: colors.successSoft };
    case "paysBack":
      return {
        parts: ["Pays back", money(state.amount, currency)],
        ink: colors.accentPressed,
        back: colors.accentSoft,
      };
  }
}

function LinkPill({ state, row }: { state: LinkState; row: TransactionRow }) {
  const { parts, ink, back } = pillOf(state, row);
  return (
    <View style={[styles.pill, { backgroundColor: back }]}>
      {/* As one text, an amount with little room would be broken in the middle. */}
      {parts.map((part) => (
        <Txt
          key={part}
          look="small"
          color={ink}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.pillText}
        >
          {part}
        </Txt>
      ))}
    </View>
  );
}

interface NothingProps {
  hasAny: boolean;
  canAdd: boolean;
  onAdd: () => void;
}

const Nothing = ({ hasAny, canAdd, onAdd }: NothingProps) =>
  hasAny ? (
    <Txt look="label" style={styles.nothing}>
      No transactions match your filters.
    </Txt>
  ) : (
    <View style={styles.none}>
      <Empty
        icon="list"
        title="No transactions yet"
        text="Add what your household spends and earns."
      >
        {canAdd && <Button label="Add a transaction" icon="plus" onPress={onAdd} />}
      </Empty>
    </View>
  );

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  search: { paddingHorizontal: GAP },
  chips: { paddingHorizontal: GAP, paddingVertical: 10, gap: 8, alignItems: "center" },
  chip: {
    minHeight: 34,
    maxWidth: 220,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 12,
    paddingRight: 8,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  chipText: { flexShrink: 1 },
  clear: { paddingHorizontal: 6 },
  list: { paddingHorizontal: GAP, paddingBottom: 28 },
  totals: { flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  total: { flex: 1 },
  day: { marginTop: 18, marginBottom: 8, marginHorizontal: 4, fontWeight: "600" },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderCurve: "continuous",
  },
  first: { borderTopWidth: 1, borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  last: { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  pressed: { backgroundColor: colors.surface2 },
  rowText: { flex: 1 },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 3,
    maxWidth: "100%",
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 10,
  },
  pillText: { flexShrink: 1, fontWeight: "600", fontSize: 12 },
  nothing: { paddingVertical: 32, textAlign: "center" },
  none: { paddingTop: GAP },
  empty: { paddingHorizontal: GAP },
});
