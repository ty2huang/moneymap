import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import { saveEdits, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { ACCOUNT_GROUPS, ACCOUNT_TYPES, groupOf, isOwed } from "../data/accounts";
import { changesTo } from "../data/changes";
import type { Account, Edit, Patch } from "../data/model";
import { todayISO } from "../lib/dates";
import { sumText } from "../lib/money";
import { uuidv7 } from "../lib/uuid";
import { Dialog } from "../ui/Dialog";
import { menuButtonOrMain } from "../ui/focus";
import { Icon, type IconName } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { toast } from "../ui/toast";
import { AccountForm } from "./AccountForm";
import { AccountRow } from "./AccountRow";
import { useBalances } from "./balances";

type Open =
  | { what: "add" }
  | { what: "menu"; id: string; anchor: Element }
  // As it was when the form opened, because someone else can change it meanwhile.
  | { what: "edit"; id: string; opened: Account }
  | { what: "disable" | "delete"; id: string };

const ALL = "all";
const JOINT = "joint";

export function AccountsPage() {
  const { client, people } = useHousehold();
  const navigate = useNavigate();
  const records = useHouseholdState((s) => s.records.account);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHouseholdState(
    (s) => [...s.records.householdSettings.values()][0]?.currency ?? "CAD",
  );
  const balances = useBalances();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState(ALL);
  const [isShowingDisabled, setIsShowingDisabled] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const accounts = [...records.values()];
  const active = accounts.filter((a) => !a.disabledOn);
  const disabledCount = accounts.length - active.length;
  const chosen = open && "id" in open ? records.get(open.id) : undefined;
  const fromMenu = { onClose: close, returnFocus: () => menuButtonOrMain(chosen?.id ?? "") };

  const text = q.trim().toLowerCase();
  const visible = accounts.filter(
    (a) =>
      (isShowingDisabled || !a.disabledOn) &&
      (owner === ALL || (a.ownerId ?? JOINT) === owner) &&
      [a.name, a.institution, ACCOUNT_TYPES[a.type].label, a.last4]
        .join(" ")
        .toLowerCase()
        .includes(text),
  );
  const balanceOf = (a: Account) => balances?.get(a.id);
  // Unknown until every balance in it is.
  function total(list: Account[], sign: (a: Account) => 1 | -1 = () => 1): string {
    const amounts = [];
    for (const a of list) {
      const cents = balanceOf(a);
      if (cents === undefined) return "…";
      amounts.push({ cents: sign(a) * cents, currency: a.currency });
    }
    return sumText(amounts, home);
  }
  const inOrder = (a: Account, b: Account) =>
    Number(Boolean(a.disabledOn)) - Number(Boolean(b.disabledOn)) ||
    Number(a.currency !== home) - Number(b.currency !== home) ||
    (balanceOf(b) ?? 0) - (balanceOf(a) ?? 0) ||
    a.name.localeCompare(b.name);

  async function save(edit: Edit, message: string) {
    close();
    if (await saveEdits(client, [edit])) toast(message);
  }
  const update = (a: Account, patch: Patch<"account">, message: string) =>
    save({ op: "update", kind: "account", id: a.id, patch }, message);

  function add(values: Omit<Account, "id" | "disabledOn">) {
    const id = uuidv7();
    const record = { ...values, id, disabledOn: null };
    void save({ op: "create", kind: "account", id, record }, `Added ${values.name}`);
  }
  function change(opened: Account, values: Omit<Account, "id" | "disabledOn">) {
    const changes = changesTo(opened, values);
    if (!changes) return close();
    const edit: Edit = { op: "update", kind: "account", id: opened.id, ...changes };
    void save(edit, `Saved ${values.name}`);
  }

  function menuOf(a: Account): MenuEntry[] {
    const view: MenuEntry = {
      label: "View transactions",
      icon: "list",
      onAction: () => void navigate({ to: "/transactions", search: { account: a.id } }),
    };
    if (!canEdit) return [view];
    const edit: MenuEntry = {
      label: "Edit details",
      icon: "pencil",
      onAction: () => setOpen({ what: "edit", id: a.id, opened: a }),
    };
    if (!a.disabledOn) {
      return [
        view,
        edit,
        { divider: "end" },
        {
          label: "Disable account",
          icon: "power",
          onAction: () => setOpen({ what: "disable", id: a.id }),
        },
      ];
    }
    return [
      {
        label: "Enable account",
        icon: "rotate",
        onAction: () => void update(a, { disabledOn: null }, `Enabled ${a.name}`),
      },
      view,
      edit,
      { divider: "end" },
      {
        label: "Delete permanently",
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

  return (
    <>
      <PageHeader title="Accounts" subtitle="What your household holds and owes." canEdit={canEdit}>
        {accounts.length > 0 && addButton("Add account")}
      </PageHeader>
      {accounts.length === 0 ? (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="wallet" size={22} />
          </div>
          <h2>No accounts yet</h2>
          <p>
            Add your chequing and savings accounts, credit cards, loans and investment accounts.
            Most households start with three to six.
          </p>
          {canEdit && addButton("Add your first account")}
        </div>
      ) : (
        <>
          <div className="stats">
            <Stat
              label="Held in accounts"
              icon="landmark"
              value={total(active.filter((a) => !isOwed(groupOf(a))))}
              note="Cash, savings & investments"
            />
            <Stat
              label="Owed"
              icon="card"
              value={total(active.filter((a) => isOwed(groupOf(a))))}
              note="Credit cards, loans & lines of credit"
            />
            <Stat
              label="Net, accounts only"
              icon="wallet"
              value={total(active, (a) => (isOwed(groupOf(a)) ? -1 : 1))}
              note="Before assets like your home"
            />
          </div>
          <div className="toolbar">
            <div className="search">
              <Icon name="search" size={16} />
              <input
                className="input"
                type="search"
                placeholder="Search accounts"
                aria-label="Search accounts"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <select
              className="select select-auto"
              aria-label="Filter by owner"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            >
              <option value={ALL}>All owners</option>
              <option value={JOINT}>Joint</option>
              {people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
            </select>
            <span className="spacer" />
            {disabledCount > 0 && (
              <label className="switch">
                <input
                  type="checkbox"
                  checked={isShowingDisabled}
                  onChange={(e) => setIsShowingDisabled(e.target.checked)}
                />
                <span className="switch-track" aria-hidden="true" />
                <span>Show disabled ({disabledCount})</span>
              </label>
            )}
          </div>
          <div className="groups">
            {ACCOUNT_GROUPS.map(({ group, label, icon }) => {
              const rows = visible.filter((a) => groupOf(a) === group).sort(inOrder);
              if (!rows.length) return null;
              return (
                <GroupCard
                  key={group}
                  label={label}
                  icon={icon}
                  owed={isOwed(group)}
                  count={rows.length}
                  total={total(rows.filter((a) => !a.disabledOn))}
                >
                  {rows.map((a) => (
                    <AccountRow
                      key={a.id}
                      account={a}
                      balance={balanceOf(a)}
                      home={home}
                      onOpenMenu={(anchor) => setOpen({ what: "menu", id: a.id, anchor })}
                    />
                  ))}
                </GroupCard>
              );
            })}
            {visible.length === 0 && (
              <div className="card empty-inline">
                No accounts to show.{" "}
                {(text || owner !== ALL) && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setQ("");
                      setOwner(ALL);
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>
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
      {open?.what === "add" && <AccountForm account={null} onSave={add} onClose={close} />}
      {open?.what === "edit" && chosen && (
        <AccountForm
          account={open.opened}
          onSave={(values) => change(open.opened, values)}
          {...fromMenu}
        />
      )}
      {open?.what === "disable" && chosen && (
        <Dialog
          title={`Disable ${chosen.name}?`}
          size="sm"
          submitLabel="Disable account"
          onSubmit={() =>
            void update(chosen, { disabledOn: todayISO() }, `Disabled ${chosen.name}`)
          }
          {...fromMenu}
        >
          <p className="confirm-text">
            Disabled accounts can’t be used for new transactions, and are left out of totals.
            Existing ones are kept, and you can enable the account again at any time.
          </p>
        </Dialog>
      )}
      {open?.what === "delete" && chosen && (
        <DeleteDialog
          account={chosen}
          onDelete={() =>
            void save({ op: "delete", kind: "account", id: chosen.id }, `Deleted ${chosen.name}`)
          }
          {...fromMenu}
        />
      )}
    </>
  );
}

interface StatProps {
  label: string;
  icon: IconName;
  value: string;
  note: string;
}

function Stat({ label, icon, value, note }: StatProps) {
  return (
    <div className="card stat">
      <div className="stat-label">
        <Icon name={icon} size={15} /> {label}
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-sub">{note}</div>
    </div>
  );
}

interface GroupCardProps {
  label: string;
  icon: IconName;
  owed: boolean;
  count: number;
  total: string;
  children: ReactNode;
}

function GroupCard({ label, icon, owed, count, total, children }: GroupCardProps) {
  const id = useId();
  return (
    <section className="card group-card" aria-labelledby={id}>
      <div className="group-header">
        <div className="group-title">
          <span className="group-icon">
            <Icon name={icon} size={16} />
          </span>
          <h2 id={id}>{label}</h2>
          <span className="count-pill">{count}</span>
        </div>
        <div className="group-total">
          <small>{owed ? "Total owed" : "Total"}</small>
          {total}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table accounts-table">
          <thead>
            <tr>
              <th>Account</th>
              <th className="col-type">Type</th>
              <th className="col-owner hide-md">Owner</th>
              <th className="num col-start hide-sm">Starting balance</th>
              <th className="num col-balance">{owed ? "Owed now" : "Current balance"}</th>
              <th className="col-actions">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}

interface DeleteDialogProps {
  account: Account;
  onDelete: () => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

function DeleteDialog({ account, onDelete, ...dialog }: DeleteDialogProps) {
  const count = useHouseholdState(
    (s) => [...s.records.transaction.values()].filter((t) => t.accountId === account.id).length,
  );
  return (
    <Dialog
      title={`Delete ${account.name}?`}
      size="sm"
      submitLabel="Delete permanently"
      isDanger
      onSubmit={onDelete}
      {...dialog}
    >
      <p className="confirm-text">
        {count > 0 && (
          <>
            This also deletes{" "}
            <strong>{count === 1 ? "its 1 transaction" : `its ${count} transactions`}</strong>.{" "}
          </>
        )}
        This can’t be undone.
      </p>
    </Dialog>
  );
}
