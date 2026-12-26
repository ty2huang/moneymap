import { startFor } from "@moneymap/client/data/startDate";
import { totalsOf } from "@moneymap/client/transactions/rows";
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
import { NothingYet } from "../lists/NothingYet";
import { ALL } from "../lists/period";
import { Chips, IconChip } from "../ui/Chip";
import { SearchBox } from "../ui/Sheet";
import { Sums, sumsOf } from "../ui/Sums";
import { colors } from "../ui/theme";
import { categoryFilterOptions, Filters } from "./Filters";
import { TransactionLine } from "./TransactionLine";
import { isWhole, shownIn, stillThere, wholeView } from "./view";

export function TransactionList() {
  const { transactions: store } = useHousehold().views;
  const data = useTransactions();
  const startFrom = startFor(useSettings(), "transactions");
  const chosen = useStore(store);
  const view = useMemo(() => stillThere(chosen, data, startFrom), [chosen, data, startFrom]);
  // Typing stays quick while the list catches up.
  const filter = useDeferredValue(view);
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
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
        hasFab={canEdit && accounts.some((a) => !a.disabledOn)}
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
            <Sums
              sums={sumsOf(totalsOf(shown), home, {
                Income: colors.success,
                "Owed back": colors.warning,
              })}
            />
          </>
        }
        empty={
          data.rows.length ? (
            <NothingFound
              what="transactions"
              onClear={() => store.setState({ ...wholeView, period: ALL })}
            />
          ) : (
            <NothingYet
              icon="list"
              title="No transactions yet"
              text="Add what your household spends and earns."
              add={{ label: "Add a transaction", href: "/transaction-form/new" }}
              accounts={accounts}
              needs={{
                title: "Add an account first",
                text: "Every transaction belongs to one, such as a chequing account or a credit card.",
              }}
            />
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
