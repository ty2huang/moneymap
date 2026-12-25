import { METHODS, valueEdit, valuesOf, worthOf } from "@moneymap/client/data/assets";
import { changesTo } from "@moneymap/client/data/changes";
import type { Asset, Edit } from "@moneymap/client/data/model";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances } from "../app/useReport";
import { ChangeHistory } from "../history/ChangeHistory";
import { ConfirmDelete } from "../ui/ConfirmDelete";
import { DatedList } from "../ui/DatedList";
import { percent } from "../ui/Delta";
import { Dialog } from "../ui/Dialog";
import { menuButtonOrMain } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Stat } from "../ui/Stat";
import { toast } from "../ui/toast";
import { AddAsset } from "./AddAsset";
import { AssetCard } from "./AssetCard";
import { AssetForm, type AssetValues } from "./AssetForm";
import { LoanDialog } from "./loan";
import { SoldDialog } from "./SoldDialog";
import { ValueDialog } from "./ValueDialog";

type Open =
  | { what: "add" }
  | { what: "menu"; id: string; anchor: Element }
  // As it was when the form opened, because someone else can change it meanwhile.
  | { what: "edit"; id: string; opened: Asset }
  | { what: "value" | "values" | "changes" | "loan" | "sold" | "delete"; id: string };

function sumOf(amounts: readonly (number | null | undefined)[]): number | null | undefined {
  let sum = 0;
  for (const cents of amounts) {
    if (cents == null) return cents;
    sum += cents;
  }
  return sum;
}

export function AssetsPage() {
  const { client, people } = useHousehold();
  const navigate = useNavigate();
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

  const nameOf = (userId: string | null) =>
    userId ? (people.find((p) => p.userId === userId)?.name ?? "Former member") : "Joint";
  const whole = (cents: number) => money(cents, home, { whole: true });
  const worth = (a: Asset) => worthOf(a, records)?.value ?? 0;
  const value = owned.reduce((sum, a) => sum + worth(a), 0);
  // A loan on two assets counts once.
  const loanIds = new Set(owned.flatMap((a) => a.loanId ?? []));
  // Null without an exchange rate, and undefined until the server has worked it out.
  const owedOn = (loanId: string | null) => (loanId ? balances?.get(loanId)?.home : 0);
  const amounts = [...loanIds].map(owedOn);
  const owed = sumOf(amounts);
  const owedText = (of: (cents: number) => number) =>
    owed === undefined ? "…" : owed === null ? "Unknown" : whole(of(owed));

  async function save(edits: Edit[], message: string) {
    close();
    if (await saveEdits(client, edits, { allOrNothing: true })) toast(message);
  }

  function change(opened: Asset, values: AssetValues) {
    const changes = changesTo(opened, values);
    if (!changes) return close();
    void save([{ op: "update", kind: "asset", id: opened.id, ...changes }], `Saved ${values.name}`);
  }
  const update = (a: Asset, patch: Partial<Asset>, message: string) =>
    void save([{ op: "update", kind: "asset", id: a.id, patch }], message);

  function menuOf(a: Asset): MenuEntry[] {
    const values: MenuEntry = {
      label: "Valuation history",
      icon: "clock",
      onAction: () => setOpen({ what: "values", id: a.id }),
    };
    const changes: MenuEntry = {
      label: "Change history",
      icon: "history",
      onAction: () => setOpen({ what: "changes", id: a.id }),
    };
    if (!canEdit) return [values, changes];
    const edit: MenuEntry = {
      label: "Edit details",
      icon: "pencil",
      onAction: () => setOpen({ what: "edit", id: a.id, opened: a }),
    };
    const remove: MenuEntry[] = [
      { divider: "end" },
      {
        label: "Delete",
        icon: "trash",
        isDanger: true,
        onAction: () => setOpen({ what: "delete", id: a.id }),
      },
    ];
    if (a.soldOn) {
      return [
        {
          label: "Restore to active",
          icon: "rotate",
          onAction: () => update(a, { soldOn: null, soldPrice: null }, `Restored ${a.name}`),
        },
        edit,
        values,
        changes,
        ...remove,
      ];
    }
    return [
      {
        label: "Update value",
        icon: "refresh",
        onAction: () => setOpen({ what: "value", id: a.id }),
      },
      edit,
      { label: "Mark as sold", icon: "sold", onAction: () => setOpen({ what: "sold", id: a.id }) },
      changes,
      ...remove,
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
        subtitle="What your household owns and what it’s worth."
        canEdit={canEdit}
      >
        {addButton("Add asset")}
      </PageHeader>
      {assets.length === 0 ? (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="home" size={22} />
          </div>
          <h2>No assets yet</h2>
          <p>
            Add your home, vehicles or anything else of value, with what it’s worth today. Your net
            worth will include them.
          </p>
          {canEdit && addButton("Add your first asset")}
        </div>
      ) : (
        <>
          <div className="stats stats-sum">
            <Stat
              label="Total value"
              icon="home"
              value={whole(value)}
              note={`${owned.length} asset${owned.length === 1 ? "" : "s"}`}
            />
            <Stat
              label="Owed against assets"
              icon="percent"
              value={owedText((cents) => cents)}
              note={
                owed === null
                  ? "There’s no exchange rate for a loan yet"
                  : "Linked mortgages & loans"
              }
            />
            <Stat
              label="Equity"
              icon="shield"
              value={owedText((cents) => value - cents)}
              note={
                owed != null && value ? `${percent((value - owed) / value, 0)} of total value` : "—"
              }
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
          <div className="asset-grid">
            {shown.map((a) => (
              <AssetCard
                key={a.id}
                asset={a}
                ownerName={nameOf(a.ownerId)}
                worth={worthOf(a, records)}
                loan={a.loanId ? records.account.get(a.loanId) : undefined}
                owed={owedOn(a.loanId)}
                home={home}
                onLinkLoan={canEdit ? () => setOpen({ what: "loan", id: a.id }) : undefined}
                onOpenMenu={(anchor) => setOpen({ what: "menu", id: a.id, anchor })}
              />
            ))}
            {canEdit && (
              <button type="button" className="add-card" onClick={() => setOpen({ what: "add" })}>
                <span className="add-icon">
                  <Icon name="plus" />
                </span>
                <strong>Add an asset</strong>
                <span>A home, vehicle, jewelry, a share in a business…</span>
              </button>
            )}
          </div>
          {shown.length === 0 && !canEdit && (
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
      {open?.what === "add" && <AddAsset onClose={close} />}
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
          worth={worthOf(chosen, records)}
          home={home}
          onSave={(now) =>
            void save(
              [valueEdit(chosen.id, now, records)],
              `Updated ${chosen.name} to ${whole(now.value)}`,
            )
          }
          {...fromMenu}
        >
          <History asset={chosen} home={home} />
        </ValueDialog>
      )}
      {open?.what === "loan" && chosen && (
        <LoanDialog
          asset={chosen}
          onSave={(loanId) =>
            update(chosen, { loanId }, loanId ? `Linked a loan to ${chosen.name}` : "Saved")
          }
          onAddLoan={() => void navigate({ to: "/accounts" })}
          {...fromMenu}
        />
      )}
      {open?.what === "sold" && chosen && (
        <SoldDialog
          asset={chosen}
          worth={worthOf(chosen, records)?.value ?? null}
          loan={chosen.loanId ? records.account.get(chosen.loanId) : undefined}
          home={home}
          onSave={(soldOn, soldPrice) =>
            update(chosen, { soldOn, soldPrice }, `Marked ${chosen.name} as sold`)
          }
          {...fromMenu}
        />
      )}
      {open?.what === "values" && chosen && (
        <Dialog title="Valuation history" description={chosen.name} {...fromMenu}>
          <History asset={chosen} home={home} />
        </Dialog>
      )}
      {open?.what === "changes" && chosen && (
        <ChangeHistory id={chosen.id} name={chosen.name} {...fromMenu} />
      )}
      {open?.what === "delete" && chosen && (
        <ConfirmDelete
          title={`Delete ${chosen.name}?`}
          onDelete={() =>
            void save([{ op: "delete", kind: "asset", id: chosen.id }], `Deleted ${chosen.name}`)
          }
          {...fromMenu}
        >
          This permanently removes the asset and its valuation history, also from your past net
          worth. If you sold it, <strong>Mark as sold</strong> keeps the record instead. This can’t
          be undone.
        </ConfirmDelete>
      )}
    </>
  );
}

function History({ asset, home }: { asset: Asset; home: Currency }) {
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const { purchasedOn, purchasePrice, soldOn, soldPrice } = asset;
  const fixed = (what: string, date: string | null, cents: number | null) =>
    date && cents !== null
      ? [{ id: what, date, text: money(cents, home, { whole: true }), note: what }]
      : [];
  const items = [
    ...fixed("Sold", soldOn, soldPrice),
    ...valuesOf(asset.id, records).map((v) => ({
      id: v.id,
      date: v.date,
      text: money(v.value, home, { whole: true }),
      note: METHODS[v.method],
      ...(canEdit && {
        onDelete: () => void saveEdits(client, [{ op: "delete", kind: "assetValue", id: v.id }]),
        deleteLabel: `Delete the value from ${fmtDate(v.date)}`,
      }),
    })),
    ...fixed("Purchased", purchasedOn, purchasePrice),
  ];
  return <DatedList title="Valuation history" amount="Value" items={items} />;
}
