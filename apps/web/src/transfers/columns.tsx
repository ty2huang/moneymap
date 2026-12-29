import { sameAccountName } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";
import { fmtDate, parseDate } from "@moneymap/client/lib/dates";
import { type Currency, centsText, money, parseMoney } from "@moneymap/client/lib/money";
import { numberError } from "@moneymap/client/lib/typedNumber";
import {
  costOf,
  ELSEWHERE,
  isExchange,
  receivedIn,
  receivedOf,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { accountOptions, Clipped, dateColumn, Ghost, Need, parseAccount } from "../sheet/cells";
import type { Column, NamedFilter, Parsed } from "../sheet/types";

const COSTS = { fee: "Fee", interest: "Interest" };

export interface SheetContext {
  accounts: Account[];
  home: Currency;
  canEdit: boolean;
}

type TransferColumn = Column<TransferRow, TransferPatch>;

function parseAmount(text: string): { cents: number } | { error: string } {
  const cents = parseMoney(text)?.cents;
  return cents === undefined
    ? { error: numberError(text, `“${text}” isn’t an amount.`) }
    : { cents: Math.abs(cents) };
}

export const nameIn = (accounts: Account[]) => (id: string) =>
  accounts.find((a) => a.id === id)?.name ?? "";

function sideColumn(
  { accounts }: SheetContext,
  side: "from" | "to",
  label: string,
): TransferColumn {
  const patchOf = (id: string | null): TransferPatch =>
    side === "from" ? { fromId: id } : { toId: id };
  const nameOf = (row: TransferRow) => row[side]?.name ?? ELSEWHERE;
  return {
    key: side,
    isAccount: true,
    label,
    width: 182,
    render(row) {
      if (row.isNew)
        return <Ghost text={row[side]?.name ?? (side === "to" ? "New transfer" : "Account")} />;
      return row[side] ? (
        <Clipped text={nameOf(row)} />
      ) : (
        <span className="muted" title="Not an account in MoneyMap">
          {ELSEWHERE}
        </span>
      );
    },
    text: nameOf,
    options: (row) => [
      ...accountOptions(accounts, row[side]?.id ?? null, patchOf),
      {
        label: ELSEWHERE,
        meta: "Not in MoneyMap",
        group: "Other",
        patch: patchOf(null),
        isCurrent: !row.isNew && !row[side],
      },
    ],
    parse(text, row): Parsed<TransferPatch> {
      if (!sameAccountName(ELSEWHERE, text)) {
        return parseAccount(accounts, text, row[side]?.id ?? null, patchOf);
      }
      if (accounts.some((a) => sameAccountName(a.name, ELSEWHERE))) {
        return { error: `“${ELSEWHERE}” also means outside MoneyMap. Choose from the list.` };
      }
      return { patch: patchOf(null) };
    },
    clear: () => patchOf(null),
    filter: {
      item: (row) => ({ key: row[side]?.id ?? ELSEWHERE, label: nameOf(row) }),
      nameOf: nameIn(accounts),
    },
    sortBy: nameOf,
  };
}

export function transferColumns(context: SheetContext): TransferColumn[] {
  const { home } = context;
  return [
    { ...dateColumn<TransferRow>(), label: "Sent" },
    {
      key: "receivedOn",
      label: "Received",
      width: 106,
      isDate: true,
      render(row) {
        const text = fmtDate(row.receivedOn);
        return row.isNew ? <Ghost text={text} /> : text;
      },
      text: (row) => row.receivedOn,
      parse(text) {
        const receivedOn = parseDate(text);
        return receivedOn
          ? { patch: { receivedOn } }
          : { error: `“${text}” isn’t a date. Try Dec 5 or 2026-12-05.` };
      },
      clear: (row) => ({ receivedOn: row.date }),
      filter: { date: (row) => row.receivedOn },
      sortBy: (row) => row.receivedOn,
    },
    sideColumn(context, "from", "From"),
    sideColumn(context, "to", "To"),
    {
      key: "sent",
      label: "Amount sent",
      width: 126,
      isNumeric: true,
      render(row) {
        if (row.isNew) return <Ghost text="0.00" />;
        return row.sent === null ? <Need text="Add amount" /> : money(row.sent, sentIn(row, home));
      },
      text: (row) => (row.sent === null ? "" : centsText(row.sent)),
      parse(text) {
        const read = parseAmount(text);
        if ("error" in read) return read;
        return read.cents
          ? { patch: { sent: read.cents } }
          : { error: "Enter an amount other than zero." };
      },
      clear: () => ({ sent: null }),
      cents: (row) => (row.sent === null ? null : { cents: row.sent, currency: sentIn(row, home) }),
      filter: { cents: (row) => row.sent },
      sortBy: (row) => row.sent,
    },
    {
      key: "received",
      label: "Amount received",
      width: 166,
      isNumeric: true,
      help: (
        <>
          <span className="tip-row">
            The same as the amount sent, until you change it. If less arrived, the rest counts as a{" "}
            <strong>fee</strong>.
          </span>
          <span className="tip-row">
            For a mortgage or loan payment, enter the principal. The rest counts as{" "}
            <strong>interest</strong>.
          </span>
        </>
      ),
      render(row) {
        if (row.isNew) return null;
        if (row.received !== null) {
          const cost = costOf(row);
          const title = cost?.cents
            ? `${COSTS[cost.what]}: ${money(cost.cents, sentIn(row, home))}`
            : undefined;
          return <span title={title}>{money(row.received, receivedIn(row, home))}</span>;
        }
        if (row.sent === null) return null;
        return isExchange(row) ? (
          <span className="muted" title="Worked out from the exchange rate until you enter it">
            Estimated
          </span>
        ) : (
          <span className="muted">{money(row.sent, receivedIn(row, home))}</span>
        );
      },
      text(row) {
        const cents = receivedOf(row);
        return cents === null ? "" : centsText(cents);
      },
      editText: (row) => (row.received === null ? "" : centsText(row.received)),
      parse(text) {
        const read = parseAmount(text);
        return "error" in read ? read : { patch: { received: read.cents } };
      },
      clear: () => ({ received: null }),
      cents(row) {
        const cents = receivedOf(row);
        return cents === null ? null : { cents, currency: receivedIn(row, home) };
      },
      filter: { cents: receivedOf },
      sortBy: receivedOf,
    },
    {
      key: "description",
      label: "Description",
      width: 120,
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

// Either end, for opening this page from somewhere that's about one account.
export const ownAccountFilter = (accounts: Account[]): NamedFilter<TransferRow> => ({
  key: "account",
  label: "To or from",
  filter: {
    keysOf: ({ from, to }) => [from, to].flatMap((account) => account?.id ?? []),
    nameOf: nameIn(accounts),
  },
});
