import type { Edit } from "@moneymap/client/data/model";
import { shareKey } from "@moneymap/client/data/prices";
import { fetchHoldings } from "@moneymap/client/data/reports";
import { stockKey, unclearSymbols } from "@moneymap/client/investments/rows";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useKeptState } from "../app/useKeptState";
import { useReport } from "../app/useReport";
import { mainButton } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Menu, type MenuEntry } from "../ui/Menu";
import { NARROW, useMedia } from "../ui/media";
import { toast } from "../ui/toast";
import { HoldingsTable } from "./HoldingsTable";
import { PriceHistory } from "./PriceHistory";
import { PricesDialog } from "./PricesDialog";
import { type HeldStock, isDownloaded, type Position } from "./positions";

type Open =
  | { what: "menu"; stock: HeldStock; accountIds: string[]; anchor: Element }
  | { what: "prices"; stock: HeldStock | null; anchor?: Element }
  | { what: "history"; stock: HeldStock; anchor: Element };

const ALL = "all";
const NOTHING_CLOSED: ReadonlySet<string> = new Set();

export function HoldingsPage() {
  const { client } = useHousehold();
  const navigate = useNavigate();
  const accounts = useHouseholdState((s) => s.records.account);
  const trades = useHouseholdState((s) => s.records.trade);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHomeCurrency();
  const isNarrow = useMedia(NARROW);
  const holdings = useReport(["holdings"], fetchHoldings);
  const [accountId, setAccountId] = useKeptState("holdings.account", ALL);
  const [closed, setClosed] = useKeptState("holdings.closed", NOTHING_CLOSED);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const unclear = useMemo(() => unclearSymbols(trades.values()), [trades]);
  const positions = (holdings ?? []).flatMap((h): Position[] => {
    const account = accounts.get(h.accountId);
    if (!account || account.disabledOn) return [];
    return [{ ...h, currency: account.currency, isUnclear: unclear.has(h.symbol) }];
  });
  const holding = [...new Set(positions.map((h) => h.accountId))]
    .flatMap((id) => accounts.get(id) ?? [])
    .sort((a, b) => a.name.localeCompare(b.name));
  const chosen = holding.some(({ id }) => id === accountId) ? accountId : ALL;
  const shown = positions.filter((h) => chosen === ALL || h.accountId === chosen);
  const isForeign = shown.some(({ currency }) => currency !== home);
  const unpriced = new Set(shown.filter((h) => h.price === null).map(stockKey)).size;
  const notes = [
    shown.some(isDownloaded) && "Prices from Yahoo Finance",
    isForeign && `Values and gains in ${home}`,
    unpriced > 0 && `Without ${unpriced} that ${unpriced === 1 ? "has" : "have"} no price`,
  ].filter(Boolean);
  const unconverted = shown.filter((h) => h.value !== null && h.valueHome === null);

  const priced = [...new Map(positions.map((h) => [shareKey(h), h])).values()].sort((a, b) =>
    a.symbol.localeCompare(b.symbol),
  );
  const notDownloaded = priced.filter((h) => !isDownloaded(h));

  async function savePrices(edits: Edit[]) {
    close();
    if (!edits.length) return;
    const count = edits.length === 1 ? "Price saved" : `${edits.length} prices saved`;
    if (await saveEdits(client, edits)) toast(count);
  }
  const openTrades = (stock: HeldStock, accountIds: string[]) =>
    void navigate({
      to: "/investments",
      state: { filters: { symbol: { keys: [stockKey(stock)] }, account: { keys: accountIds } } },
    });
  function toggle(id: string) {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    setClosed(next);
  }

  const menuOf = ({ stock, accountIds, anchor }: Extract<Open, { what: "menu" }>): MenuEntry[] => [
    ...(canEdit
      ? [
          {
            label: "Type in a price",
            icon: "pencil",
            onAction: () => setOpen({ what: "prices", stock, anchor }),
          } as const,
        ]
      : []),
    {
      label: "Price history",
      icon: "clock",
      onAction: () => setOpen({ what: "history", stock, anchor }),
    },
    { label: "View trades", icon: "trending", onAction: () => openTrades(stock, accountIds) },
  ];

  const returnFocus = () => {
    const anchor = open?.what === "menu" ? undefined : open?.anchor;
    return anchor instanceof HTMLElement ? anchor : mainButton();
  };

  const header = (
    <PageHeader
      title="Holdings"
      subtitle="Stocks and funds your household holds now."
      canEdit={canEdit}
    >
      {notDownloaded.length > 0 && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setOpen({ what: "prices", stock: null })}
        >
          <Icon name="pencil" size={16} /> Type in prices
        </button>
      )}
    </PageHeader>
  );

  if (holdings && !positions.length) {
    return (
      <>
        {header}
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="briefcase" size={22} />
          </div>
          <h2>No holdings yet</h2>
          <p>Once there are trades on the Investments page, what you still hold shows here.</p>
          <Link to="/investments" className="btn btn-primary">
            Go to Investments
          </Link>
        </div>
      </>
    );
  }
  return (
    <div className="sheet-page is-page-width">
      {header}
      <LeftOut
        currencies={[...new Set(unconverted.map(({ currency }) => currency))]}
        what="Stocks and funds"
      />
      {(holding.length > 1 || notes.length > 0) && (
        <div className="toolbar">
          {holding.length > 1 && (
            <select
              className="select select-auto"
              aria-label="Account"
              value={chosen}
              onChange={(e) => setAccountId(e.target.value)}
            >
              <option value={ALL}>All accounts</option>
              <hr />
              {holding.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <span className="spacer" />
          {notes.length > 0 && <span className="hold-note">{notes.join(" · ")}</span>}
        </div>
      )}
      <div className="pivot-area">
        <section className="card sheet-card pivot-card" aria-label="Holdings">
          {holdings ? (
            <HoldingsTable
              positions={shown}
              accounts={accounts}
              home={home}
              canEdit={canEdit}
              closed={closed}
              onToggle={toggle}
              onOpenStock={(stock, accountIds, anchor) => {
                // The price isn't there to press.
                if (isNarrow) setOpen({ what: "menu", stock, accountIds, anchor });
                else openTrades(stock, accountIds);
              }}
              onOpenPrice={(stock, anchor) =>
                setOpen({
                  what: "menu",
                  stock,
                  accountIds: stock.parts.map((h) => h.accountId),
                  anchor,
                })
              }
            />
          ) : (
            <p className="empty-inline" role="status">
              Adding it up…
            </p>
          )}
        </section>
      </div>
      {open?.what === "menu" && (
        <Menu
          label={`Actions for ${open.stock.symbol}`}
          anchor={open.anchor}
          entries={menuOf(open)}
          onClose={closeMenu}
        />
      )}
      {open?.what === "prices" && (
        <PricesDialog
          shares={
            open.stock
              ? priced.filter((x) => open.stock && shareKey(x) === shareKey(open.stock))
              : notDownloaded
          }
          onSave={(edits) => void savePrices(edits)}
          onClose={close}
          returnFocus={returnFocus}
        />
      )}
      {open?.what === "history" && (
        <PriceHistory
          share={open.stock}
          canEdit={canEdit}
          onDelete={(price) =>
            void saveEdits(client, [{ op: "delete", kind: "sharePrice", id: price.id }])
          }
          onClose={close}
          returnFocus={returnFocus}
        />
      )}
    </div>
  );
}
