import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances, useReport } from "../app/useReport";
import { ACCOUNT_TYPES, groupOf } from "../data/accounts";
import type { Account, Edit } from "../data/model";
import { type Share, shareKey } from "../data/prices";
import { fetchHoldings, type Holding } from "../data/reports";
import { type AmountInHome, money, totalText } from "../lib/money";
import { menuButtonOrMain } from "../ui/focus";
import { GroupCard } from "../ui/GroupCard";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Stat } from "../ui/Stat";
import { toast } from "../ui/toast";
import { HoldingsTable, holdingKey } from "./HoldingsTable";
import { PriceHistory } from "./PriceHistory";
import { type PricedShare, PricesDialog } from "./PricesDialog";

type Open =
  | { what: "menu"; holding: Holding; anchor: Element }
  | { what: "prices"; holding: Holding | null }
  | { what: "history"; holding: Holding };

const ALL = "all";

export function HoldingsPage() {
  const { client, people } = useHousehold();
  const navigate = useNavigate();
  const accounts = useHouseholdState((s) => s.records.account);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHomeCurrency();
  const holdings = useReport(["holdings"], fetchHoldings);
  const balances = useBalances()?.accounts;
  const [owner, setOwner] = useState(ALL);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const currencyOf = (h: Holding) => accounts.get(h.accountId)?.currency ?? home;
  const investing = [...accounts.values()]
    .filter((a) => groupOf(a) === "investment" && !a.disabledOn)
    .filter((a) => owner === ALL || (a.ownerId ?? "") === owner)
    .sort((a, b) => a.name.localeCompare(b.name));
  const heldIn = (a: Account) => (holdings ?? []).filter((h) => h.accountId === a.id);
  const shown = investing.flatMap(heldIn);

  const inHome = (
    list: Holding[],
    of: (h: Holding) => { cents: number | null; inHome: number | null },
  ): AmountInHome[] =>
    list.flatMap((h) => {
      const { cents, inHome } = of(h);
      return cents === null ? [] : [{ cents, inHome, currency: currencyOf(h) }];
    });
  const values = (list: Holding[]) =>
    inHome(list, ({ value, valueHome }) => ({ cents: value, inHome: valueHome }));
  const gains = inHome(shown, ({ gain, gainHome }) => ({ cents: gain, inHome: gainHome }));
  const unpriced = shown.filter((h) => h.value === null).length;
  const accountTotals = investing.map((a) => {
    const balance = balances?.get(a.id);
    return balance && { cents: balance.amount, inHome: balance.home, currency: a.currency };
  });
  const totals = accountTotals.flatMap((x) => x ?? []);
  const isKnown = holdings !== undefined && totals.length === accountTotals.length;

  const priced: PricedShare[] = [
    ...new Map(
      shown.map((h): [string, PricedShare] => {
        const share = { symbol: h.symbol, exchange: h.exchange, currency: currencyOf(h) };
        return [shareKey(share), { ...share, price: h.price }];
      }),
    ).values(),
  ].sort((a, b) => a.symbol.localeCompare(b.symbol));
  const shareOf = (h: Holding): Share => ({
    symbol: h.symbol,
    exchange: h.exchange,
    currency: currencyOf(h),
  });

  async function savePrices(edits: Edit[]) {
    close();
    if (!edits.length) return;
    const count = edits.length === 1 ? "Price saved" : `${edits.length} prices saved`;
    if (await saveEdits(client, edits)) toast(count);
  }

  function menuOf(holding: Holding): MenuEntry[] {
    const trades: MenuEntry = {
      label: "View trades",
      icon: "trending",
      onAction: () =>
        void navigate({
          to: "/investments",
          search: { account: holding.accountId, symbol: holding.symbol },
        }),
    };
    const history: MenuEntry = {
      label: "Price history",
      icon: "clock",
      onAction: () => setOpen({ what: "history", holding }),
    };
    if (!canEdit) return [history, trades];
    return [
      {
        label: "Update price",
        icon: "pencil",
        onAction: () => setOpen({ what: "prices", holding }),
      },
      history,
      trades,
    ];
  }

  const hasInvesting = [...accounts.values()].some((a) => groupOf(a) === "investment");
  return (
    <>
      <PageHeader
        title="Holdings"
        subtitle="The shares you own now, worked out from your trades."
        canEdit={canEdit}
      >
        {priced.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setOpen({ what: "prices", holding: null })}
          >
            <Icon name="refresh" size={16} /> Update prices
          </button>
        )}
      </PageHeader>
      {!hasInvesting ? (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="briefcase" size={22} />
          </div>
          <h2>No investment accounts yet</h2>
          <p>Add a TFSA, RRSP, FHSA or non-registered account, then the trades you made in it.</p>
          <Link to="/accounts" className="btn btn-primary">
            Go to Accounts
          </Link>
        </div>
      ) : (
        <>
          <div className="stats">
            <Stat
              label="Shares"
              icon="trending"
              value={holdings ? totalText(values(shown), home) : "…"}
              note={
                unpriced
                  ? `Without ${unpriced} that ${unpriced === 1 ? "has" : "have"} no price`
                  : "At the latest prices"
              }
            />
            <Stat
              label="Gain on them"
              icon="bars"
              value={holdings ? signed(totalText(gains, home)) : "…"}
              note="Compared with what you paid, before fees"
            />
            <Stat
              label="Investment accounts"
              icon="briefcase"
              value={isKnown ? totalText(totals, home) : "…"}
              note="Shares and cash together"
            />
          </div>
          {people.length > 1 && (
            <div className="toolbar">
              <select
                className="select select-auto"
                aria-label="Filter by owner"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
              >
                <option value={ALL}>All owners</option>
                <option value="">Joint</option>
                {people.map((p) => (
                  <option key={p.userId} value={p.userId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="groups">
            {investing.map((account) => {
              const list = heldIn(account);
              const balance = balances?.get(account.id);
              const known = list.reduce((sum, h) => sum + (h.value ?? 0), 0);
              const { label } = ACCOUNT_TYPES[account.type];
              return (
                <GroupCard
                  key={account.id}
                  label={account.name}
                  icon="briefcase"
                  badge={label !== account.name && <span className="badge">{label}</span>}
                  total={balance ? money(balance.amount, account.currency) : "…"}
                >
                  <HoldingsTable
                    account={account}
                    holdings={list}
                    cash={balance && holdings ? balance.amount - known : undefined}
                    total={balance?.amount}
                    onOpenMenu={(holding, anchor) => setOpen({ what: "menu", holding, anchor })}
                  />
                </GroupCard>
              );
            })}
            {investing.length === 0 && (
              <div className="card empty-inline">No investment accounts to show.</div>
            )}
          </div>
        </>
      )}
      {open?.what === "menu" && (
        <Menu
          label={`Actions for ${open.holding.symbol}`}
          anchor={open.anchor}
          entries={menuOf(open.holding)}
          onClose={closeMenu}
        />
      )}
      {open?.what === "prices" && (
        <PricesDialog
          shares={
            open.holding
              ? priced.filter((x) => shareKey(x) === shareKey(shareOf(open.holding as Holding)))
              : priced
          }
          onSave={(edits) => void savePrices(edits)}
          onClose={close}
          returnFocus={() => menuButtonOrMain(open.holding ? holdingKey(open.holding) : "")}
        />
      )}
      {open?.what === "history" && (
        <PriceHistory
          share={shareOf(open.holding)}
          canEdit={canEdit}
          onDelete={(price) =>
            void saveEdits(client, [{ op: "delete", kind: "sharePrice", id: price.id }])
          }
          onClose={close}
          returnFocus={() => menuButtonOrMain(holdingKey(open.holding))}
        />
      )}
    </>
  );
}

const signed = (text: string) => (/^(−|\$0\.00$|US\$0\.00$)/.test(text) ? text : `+${text}`);
