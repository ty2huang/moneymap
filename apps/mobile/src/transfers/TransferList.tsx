import { groupOf } from "@moneymap/client/data/accounts";
import { startFor } from "@moneymap/client/data/startDate";
import { type Currency, sumTexts } from "@moneymap/client/lib/money";
import {
  costOf,
  receivedIn,
  receivedOf,
  sentIn,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { useRouter } from "expo-router";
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
import { AccountChip, DatesChip } from "../lists/filters";
import { NothingFound } from "../lists/Nothing";
import { wholeListView } from "../lists/view";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Card";
import { Chips } from "../ui/Chip";
import { SearchBox } from "../ui/Sheet";
import { type Sum, Sums } from "../ui/Sums";
import { BESIDE_BADGES, TransferLine } from "./TransferLine";
import { transfersShown, transfersStillThere } from "./view";

export function TransferList() {
  const router = useRouter();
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
      hasFab={canEdit}
      header={
        <>
          <SearchBox
            label="Search transfers"
            value={view.q}
            onChange={(q) => store.setState({ q })}
          />
          <Chips>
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
          <Sums sums={totalsOf(shown, filter.accountId, home)} />
        </>
      }
      empty={
        rows.length ? (
          <NothingFound what="transfers" onClear={() => store.setState(wholeListView)} />
        ) : (
          <Empty
            icon="transfer"
            title="No transfers yet"
            text="Add money that you move between accounts, such as to savings or to pay off a card."
          >
            {canEdit && (
              <Button
                label="Add a transfer"
                icon="plus"
                onPress={() => router.navigate("/transfer-form/new")}
              />
            )}
          </Empty>
        )
      }
      renderRow={(row) => <TransferLine row={row} home={home} />}
    />
  );
}

function totalsOf(
  rows: readonly TransferRow[],
  // The only account that's shown, whose money then came in or went out.
  accountId: string | null,
  home: Currency,
): Sum[] {
  const sent = (row: TransferRow) => ({ cents: row.sent ?? 0, currency: sentIn(row, home) });
  const received = (row: TransferRow) => ({
    cents: receivedOf(row) ?? 0,
    currency: receivedIn(row, home),
  });
  const sum = (label: string, amounts: { cents: number; currency: Currency }[]) => ({
    label,
    texts: sumTexts(amounts, home),
  });
  const loans = rows.filter(({ to }) => to && groupOf(to) === "loan");
  const costs = rows.flatMap((row) => {
    const { cents = 0 } = costOf(row) ?? {};
    return cents ? [{ cents, currency: sentIn(row, home) }] : [];
  });
  const moved = accountId
    ? [
        sum("In", rows.filter(({ toId }) => toId === accountId).map(received)),
        sum("Out", rows.filter(({ fromId }) => fromId === accountId).map(sent)),
      ]
    : [sum("Moved", rows.map(sent))];
  return [
    ...moved,
    ...(loans.length ? [sum("Loan principal", loans.map(received))] : []),
    ...(costs.length ? [sum("Interest & fees", costs)] : []),
  ];
}
