import { startFor } from "@moneymap/client/data/startDate";
import { sumTexts } from "@moneymap/client/lib/money";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { useRouter } from "expo-router";
import { useDeferredValue, useMemo, useState } from "react";
import { useStore } from "zustand";
import { accountOptions } from "../accounts/options";
import {
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useSettings,
  useToday,
  useTransactions,
} from "../household/household";
import { DatedList } from "../lists/DatedList";
import { AccountChip, ChooserChip, DatesChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Card";
import { Chips, IconChip } from "../ui/Chip";
import { SearchBox } from "../ui/Sheet";
import { Sums } from "../ui/Sums";
import { colors } from "../ui/theme";
import { categoryFilterOptions, Filters } from "./Filters";
import { TransactionLine } from "./TransactionLine";
import { isWhole, shownIn, stillThere, wholeView } from "./view";

export function TransactionList() {
  const router = useRouter();
  const { transactions: store } = useHousehold().views;
  const data = useTransactions();
  const startFrom = startFor(useSettings(), "transactions");
  const chosen = useStore(store);
  const view = useMemo(() => stillThere(chosen, data, startFrom), [chosen, data, startFrom]);
  // Typing stays quick while the list catches up.
  const filter = useDeferredValue(view);
  const canEdit = useCanEdit();
  const today = useToday();
  const [isFiltering, setIsFiltering] = useState(false);
  const shown = useMemo(
    () => shownIn(data, filter, startFrom, today),
    [data, filter, startFrom, today],
  );
  const { categories, accounts, accountName } = data;
  return (
    <>
      <DatedList
        rows={shown}
        view={store}
        hasFab={canEdit}
        header={
          <>
            <SearchBox
              label="Search transactions"
              value={view.q}
              onChange={(q) => store.setState({ q })}
            />
            <Chips>
              <IconChip
                icon="filter"
                label="All filters"
                isOn={!isWhole({ ...view, q: "" })}
                onPress={() => setIsFiltering(true)}
              />
              <DatesChip
                rows={data.rows}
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
                what="Category"
                {...(view.categoryId === null && { text: "Category" })}
                options={categoryFilterOptions(data, view.categoryId)}
                chosen={view.categoryId}
                isOn={view.categoryId !== null}
                onChoose={(categoryId) => store.setState({ categoryId })}
              />
            </Chips>
            <Totals rows={shown} />
          </>
        }
        empty={
          data.rows.length ? (
            <NothingFound what="transactions" onClear={() => store.setState(wholeView)} />
          ) : (
            <Empty
              icon="list"
              title="No transactions yet"
              text="Add what your household spends and earns."
            >
              {canEdit && (
                <Button
                  label="Add a transaction"
                  icon="plus"
                  onPress={() => router.navigate("/transaction-form/new")}
                />
              )}
            </Empty>
          )
        }
        renderRow={(row) => (
          <TransactionLine
            row={row}
            categories={categories}
            account={accountName(row.accountId)}
            canEdit={canEdit}
          />
        )}
      />
      {isFiltering && (
        <Filters
          data={data}
          view={view}
          count={shown.length}
          startFrom={startFrom}
          today={today}
          onClose={() => setIsFiltering(false)}
        />
      )}
    </>
  );
}

function Totals({ rows }: { rows: readonly TransactionRow[] }) {
  const home = useHomeCurrency();
  const sum = (cents: (row: TransactionRow) => number) =>
    sumTexts(
      rows.map((row) => ({ cents: cents(row), currency: row.currency })),
      home,
    );
  const of = (type: TransactionRow["type"]) =>
    sum((row) => (row.type === type ? (row.amount ?? 0) : 0));
  return (
    <Sums
      sums={[
        { label: "Income", texts: of("income"), color: colors.success },
        { label: "Expenses", texts: of("expense") },
        { label: "Owed back", texts: sum((row) => row.owed), color: colors.warning },
      ]}
    />
  );
}
