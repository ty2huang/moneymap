import type { Account } from "../data/model";
import { fmtDate, parseDate } from "../lib/dates";
import { type Currency, centsText, money, parseMoney } from "../lib/money";
import {
  accountOptions,
  Clipped,
  dateColumn,
  Ghost,
  Need,
  parseAccount,
  same,
} from "../sheet/cells";
import type { Column, Parsed } from "../sheet/types";
import {
  costOf,
  isExchange,
  receivedIn,
  receivedOf,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "./rows";

export const ELSEWHERE = "Elsewhere";
const COSTS = { fee: "Fee", interest: "Interest" };

export interface SheetContext {
  accounts: Account[];
  home: Currency;
  canEdit: boolean;
}

type TransferColumn = Column<TransferRow, TransferPatch>;

function parseAmount(text: string): { cents: number } | { error: string } {
  const cents = parseMoney(text)?.cents;
  return cents === undefined ? { error: `“${text}” isn’t an amount.` } : { cents: Math.abs(cents) };
}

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
    label,
    width: 158,
    render(row) {
      if (row.isNew) return <Ghost text={row[side]?.name ?? "Choose an account"} />;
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
    parse: (text): Parsed<TransferPatch> =>
      same(text, ELSEWHERE) ? { patch: patchOf(null) } : parseAccount(accounts, text, patchOf),
    clear: () => patchOf(null),
    filter: {
      item: (row) => ({ key: row[side]?.id ?? ELSEWHERE, label: nameOf(row) }),
      nameOf: (id) => accounts.find((a) => a.id === id)?.name ?? "",
    },
    sortBy: nameOf,
  };
}

export function transferColumns(context: SheetContext): TransferColumn[] {
  const { accounts, home } = context;
  // A paste can choose other accounts for a row, before its from and to are looked up again.
  const sidesNow = ({ fromId, toId }: TransferRow) => ({
    from: accounts.find((a) => a.id === fromId) ?? null,
    to: accounts.find((a) => a.id === toId) ?? null,
  });
  return [
    { ...dateColumn<TransferRow>(), label: "Sent on" },
    sideColumn(context, "from", "From"),
    sideColumn(context, "to", "To"),
    {
      key: "sent",
      label: "Amount sent",
      width: 128,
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
      width: 158,
      isNumeric: true,
      help: (
        <>
          <span className="tip-row">
            Leave this empty if everything that was sent arrived. If less did, the rest is a fee.
          </span>
          <span className="tip-row">
            On a loan payment, this is the part that lowers what you owe. The rest is interest.
          </span>
        </>
      ),
      render(row) {
        if (row.isNew) return null;
        if (row.received !== null) return money(row.received, receivedIn(row, home));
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
      key: "cost",
      label: "Fee or interest",
      width: 142,
      isNumeric: true,
      isHighFirst: true,
      help: (
        <span className="tip-row">
          What was sent but didn’t arrive. Type it here to work out the amount received.
        </span>
      ),
      render(row) {
        const cost = costOf(row);
        if (!cost?.cents) return null;
        return (
          <span className="cell-cost">
            <span className="muted">{COSTS[cost.what]}</span>
            <span>{money(cost.cents, sentIn(row, home))}</span>
          </span>
        );
      },
      text(row) {
        const cost = costOf(row);
        return cost ? centsText(cost.cents) : "";
      },
      parse(text, row, { given }) {
        if (given.includes("received")) return { patch: {} };
        const read = parseAmount(text);
        if ("error" in read) return read;
        if (isExchange(sidesNow(row))) {
          return { error: "Between two currencies, enter the amount received instead." };
        }
        if (row.sent === null) return { error: "Enter the amount sent first." };
        if (read.cents > row.sent) return { error: "That’s more than was sent." };
        return { patch: { received: row.sent - read.cents } };
      },
      clear: (row, { given }) =>
        given.includes("received") || isExchange(sidesNow(row)) ? {} : { received: null },
      cents(row) {
        const cost = costOf(row);
        return cost && { cents: cost.cents, currency: sentIn(row, home) };
      },
      filter: {
        cents: (row) => costOf(row)?.cents ?? null,
        item(row) {
          const cost = costOf(row);
          return cost?.cents ? { key: cost.what, label: COSTS[cost.what] } : null;
        },
      },
      sortBy: (row) => costOf(row)?.cents ?? null,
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
    {
      key: "receivedOn",
      label: "Received on",
      width: 118,
      isDate: true,
      render(row) {
        const text = fmtDate(row.receivedOn);
        if (row.isNew) return <Ghost text={text} />;
        return row.receivedOn === row.date ? <span className="muted">{text}</span> : text;
      },
      text: (row) => row.receivedOn,
      parse(text) {
        const receivedOn = parseDate(text);
        return receivedOn
          ? { patch: { receivedOn } }
          : { error: `“${text}” isn’t a date. Try Dec 5 or 2026-12-05.` };
      },
      clear: (row) => ({ receivedOn: row.date }),
      sortBy: (row) => row.receivedOn,
    },
  ];
}
