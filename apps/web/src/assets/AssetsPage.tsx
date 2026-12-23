import { useState } from "react";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances } from "../app/useReport";
import { METHODS, valuesOf, worthOf } from "../data/assets";
import { changesTo } from "../data/changes";
import type { Asset, Edit, ValuationMethod } from "../data/model";
import { money } from "../lib/money";
import { uuidv7 } from "../lib/uuid";
import { ConfirmDelete } from "../ui/ConfirmDelete";
import { DatedList } from "../ui/DatedList";
import { Dialog } from "../ui/Dialog";
import { menuButtonOrMain } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Stat } from "../ui/Stat";
import { toast } from "../ui/toast";
import { AssetCard } from "./AssetCard";
import { AssetForm, type AssetValues } from "./AssetForm";
import { SoldDialog } from "./SoldDialog";
import { type NewValue, ValueDialog } from "./ValueDialog";

type Open =
  | { what: "add" }
  | { what: "menu"; id: string; anchor: Element }
  // As it was when the form opened, because someone else can change it meanwhile.
  | { what: "edit"; id: string; opened: Asset }
  | { what: "value" | "history" | "sold" | "delete"; id: string };

function sumOf(amounts: readonly (number | null | undefined)[]): number | null | undefined {
  let sum = 0;
  for (const cents of amounts) {
    if (cents == null) return cents;
    sum += cents;
  }
  return sum;
}

export function AssetsPage() {
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHomeCurrency();
  const balances = useBalances()?.accounts;
  const [isShowingSold, setIsShowingSold] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const assets = [...records.asset.values()];
  const owned = assets.filter((a) => !a.soldOn);
  const soldCount = assets.length - owned.length;
  const chosen = open && "id" in open ? records.asset.get(open.id) : undefined;
  const fromMenu = { onClose: close, returnFocus: () => menuButtonOrMain(chosen?.id ?? "") };

  const worth = (a: Asset) => worthOf(a, records)?.value ?? 0;
  const value = owned.reduce((sum, a) => sum + worth(a), 0);
  // A loan on two assets counts once.
  const loanIds = new Set(owned.flatMap((a) => a.loanId ?? []));
  // Null without an exchange rate, and undefined until the server has worked it out.
  const owedOn = (loanId: string | null) => (loanId ? balances?.get(loanId)?.home : 0);
  const amounts = [...loanIds].map(owedOn);
  const owed = sumOf(amounts);
  const owedText = (of: (cents: number) => number) =>
    owed === undefined ? "…" : owed === null ? "Unknown" : money(of(owed), home);

  async function save(edits: Edit[], message: string) {
    close();
    if (await saveEdits(client, edits, { allOrNothing: true })) toast(message);
  }

  const valueEdit = (assetId: string, { date, value, method }: NewValue): Edit => {
    const saved = valuesOf(assetId, records).find((v) => v.date === date);
    if (saved) {
      return { op: "update", kind: "assetValue", id: saved.id, patch: { value, method } };
    }
    const id = uuidv7();
    return { op: "create", kind: "assetValue", id, record: { id, assetId, date, value, method } };
  };

  function add(values: AssetValues, now: NewValue | null) {
    const id = uuidv7();
    const record: Asset = { ...values, id, soldOn: null, soldPrice: null };
    void save(
      [{ op: "create", kind: "asset", id, record }, ...(now ? [valueEdit(id, now)] : [])],
      `Added ${values.name}`,
    );
  }
  function change(opened: Asset, values: AssetValues) {
    const changes = changesTo(opened, values);
    if (!changes) return close();
    void save([{ op: "update", kind: "asset", id: opened.id, ...changes }], `Saved ${values.name}`);
  }
  const update = (a: Asset, patch: Partial<Asset>, message: string) =>
    void save([{ op: "update", kind: "asset", id: a.id, patch }], message);

  function menuOf(a: Asset): MenuEntry[] {
    const history: MenuEntry = {
      label: "Value history",
      icon: "clock",
      onAction: () => setOpen({ what: "history", id: a.id }),
    };
    if (!canEdit) return [history];
    return [
      ...(a.soldOn
        ? []
        : [
            {
              label: "Update value",
              icon: "refresh",
              onAction: () => setOpen({ what: "value", id: a.id }),
            } as const,
          ]),
      history,
      {
        label: "Edit details",
        icon: "pencil",
        onAction: () => setOpen({ what: "edit", id: a.id, opened: a }),
      },
      { divider: "end" },
      a.soldOn
        ? {
            label: "Mark as not sold",
            icon: "rotate",
            onAction: () => update(a, { soldOn: null, soldPrice: null }, `${a.name} is back`),
          }
        : {
            label: "Mark as sold",
            icon: "sold",
            onAction: () => setOpen({ what: "sold", id: a.id }),
          },
      {
        label: "Delete",
        icon: "trash",
        isDanger: true,
        onAction: () => setOpen({ what: "delete", id: a.id }),
      },
    ];
  }

  const addButton = (label: string) => (
    <button type="button" className="btn btn-primary" onClick={() => setOpen({ what: "add" })}>
      <Icon name="plus" size={16} /> {label}
    </button>
  );
  const shown = assets
    .filter((a) => isShowingSold || !a.soldOn)
    .sort(
      (a, b) =>
        Number(Boolean(a.soldOn)) - Number(Boolean(b.soldOn)) ||
        worth(b) - worth(a) ||
        a.name.localeCompare(b.name),
    );

  return (
    <>
      <PageHeader
        title="Assets"
        subtitle="What you own that isn’t in an account, such as a home or a car."
        canEdit={canEdit}
      >
        {assets.length > 0 && addButton("Add asset")}
      </PageHeader>
      {assets.length === 0 ? (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="home" size={22} />
          </div>
          <h2>No assets yet</h2>
          <p>Add your home, car or anything else worth counting in your net worth.</p>
          {canEdit && addButton("Add your first asset")}
        </div>
      ) : (
        <>
          <div className="stats">
            <Stat
              label="What they’re worth"
              icon="home"
              value={money(value, home)}
              note="At the latest values"
            />
            <Stat
              label="Owed on them"
              icon="percent"
              value={owedText((cents) => cents)}
              note={
                owed === null
                  ? "There’s no exchange rate for a loan yet"
                  : "Linked mortgages and loans"
              }
            />
            <Stat
              label="Your share"
              icon="wallet"
              value={owedText((cents) => value - cents)}
              note="What would be left after paying those off"
            />
          </div>
          {soldCount > 0 && (
            <div className="toolbar">
              <span className="spacer" />
              <label className="switch">
                <input
                  type="checkbox"
                  checked={isShowingSold}
                  onChange={(e) => setIsShowingSold(e.target.checked)}
                />
                <span className="switch-track" aria-hidden="true" />
                <span>Show sold ({soldCount})</span>
              </label>
            </div>
          )}
          <div className="asset-cards">
            {shown.map((a) => (
              <AssetCard
                key={a.id}
                asset={a}
                worth={worthOf(a, records)}
                loan={a.loanId ? records.account.get(a.loanId) : undefined}
                owed={owedOn(a.loanId)}
                home={home}
                onOpenMenu={(anchor) => setOpen({ what: "menu", id: a.id, anchor })}
              />
            ))}
          </div>
          {shown.length === 0 && (
            <div className="card empty-inline">Everything here has been sold.</div>
          )}
        </>
      )}
      {open?.what === "menu" && chosen && (
        <Menu
          label={`Actions for ${chosen.name}`}
          anchor={open.anchor}
          entries={menuOf(chosen)}
          onClose={closeMenu}
        />
      )}
      {open?.what === "add" && <AssetForm asset={null} home={home} onSave={add} onClose={close} />}
      {open?.what === "edit" && chosen && (
        <AssetForm
          asset={open.opened}
          home={home}
          onSave={(values) => change(open.opened, values)}
          {...fromMenu}
        />
      )}
      {open?.what === "value" && chosen && (
        <ValueDialog
          asset={chosen}
          home={home}
          onSave={(now) => void save([valueEdit(chosen.id, now)], `Updated ${chosen.name}`)}
          {...fromMenu}
        />
      )}
      {open?.what === "sold" && chosen && (
        <SoldDialog
          asset={chosen}
          home={home}
          onSave={(soldOn, soldPrice) =>
            update(chosen, { soldOn, soldPrice }, `Marked ${chosen.name} as sold`)
          }
          {...fromMenu}
        />
      )}
      {open?.what === "history" && chosen && (
        <Dialog title={`Values of ${chosen.name}`} size="sm" {...fromMenu}>
          <DatedList items={historyOf(chosen)} />
        </Dialog>
      )}
      {open?.what === "delete" && chosen && (
        <ConfirmDelete
          title={`Delete ${chosen.name}?`}
          onDelete={() =>
            void save([{ op: "delete", kind: "asset", id: chosen.id }], `Deleted ${chosen.name}`)
          }
          {...fromMenu}
        >
          It will also disappear from your past net worth. If you sold it, mark it as sold instead.
          This can’t be undone.
        </ConfirmDelete>
      )}
    </>
  );

  function historyOf(asset: Asset) {
    const { purchasedOn, purchasePrice, soldOn, soldPrice } = asset;
    const fixed = (what: string, date: string | null, cents: number | null) =>
      date && cents !== null ? [{ id: what, date, text: money(cents, home), note: what }] : [];
    const note = (method: ValuationMethod) => METHODS[method];
    return [
      ...fixed("Sold", soldOn, soldPrice),
      ...valuesOf(asset.id, records).map((v) => ({
        id: v.id,
        date: v.date,
        text: money(v.value, home),
        note: note(v.method),
        ...(canEdit && {
          onDelete: () => void saveEdits(client, [{ op: "delete", kind: "assetValue", id: v.id }]),
          deleteLabel: `Delete the value from ${v.date}`,
        }),
      })),
      ...fixed("Bought", purchasedOn, purchasePrice),
    ];
  }
}
