import { startFor } from "@moneymap/client/data/startDate";
import { REPORT_FILTERS, totalsOf } from "@moneymap/client/transfers/rows";
import { useDeferredValue, useMemo } from "react";
import { useStore } from "zustand";
import { accountOptions } from "../accounts/options";
import {
  useCanEdit,
  useHousehold,
  useSettings,
  useToday,
  useTransfers,
} from "../household/household";
import { DatedList } from "../lists/DatedList";
import { AccountChip, DatesChip, ReportPartChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { NothingYet } from "../lists/NothingYet";
import { ALL } from "../lists/period";
import { wholeListView } from "../lists/view";
import { Chips } from "../ui/Chip";
import { SearchBox } from "../ui/Sheet";
import { Sums, sumsOf } from "../ui/Sums";
import { BESIDE_BADGES, TransferLine } from "./TransferLine";
import { onlyAccountIn, transfersShown, transfersStillThere } from "./view";

export function TransferList() {
  const { transfers: store } = useHousehold().views;
  const data = useTransfers();
  const startFrom = startFor(useSettings(), "transfers");
  const chosen = useStore(store);
  const view = useMemo(
    () => transfersStillThere(chosen, data, startFrom),
    [chosen, data, startFrom],
  );
  // Typing stays quick while the list catches up.
  const filter = useDeferredValue(view);
  const canEdit = useCanEdit();
  const today = useToday();
  const shown = useMemo(
    () => transfersShown(data, filter, startFrom, today),
    [data, filter, startFrom, today],
  );
  const { rows, accounts, home } = data;
  return (
    <DatedList
      rows={shown}
      view={store}
      inset={BESIDE_BADGES}
      hasFab={canEdit && accounts.some((a) => !a.disabledOn)}
      header={
        <>
          <SearchBox
            label="Search transfers"
            value={view.q}
            onChange={(q) => store.setState({ q })}
          />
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
          </Chips>
          <Sums sums={sumsOf(totalsOf(shown, onlyAccountIn(filter), home), home)} />
        </>
      }
      empty={
        rows.length ? (
          <NothingFound
            what="transfers"
            onClear={() => store.setState({ ...wholeListView, period: ALL })}
          />
        ) : (
          <NothingYet
            icon="transfer"
            title="No transfers yet"
            text="Add money that you move between accounts, such as to savings or to pay off a card."
            add={{ label: "Add a transfer", href: "/transfer-form/new" }}
            accounts={accounts}
            needs={{
              title: "Add an account first",
              text: "A transfer moves money into or out of one, such as to pay off a credit card.",
            }}
          />
        )
      }
      renderRow={(row) => <TransferLine row={row} home={home} />}
    />
  );
}
