import { ACCOUNT_GROUPS, ACCOUNT_TYPES, groupOf, isOwed } from "@moneymap/client/data/accounts";
import { changesTo } from "@moneymap/client/data/changes";
import type { Account, Edit, Patch } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { type AmountInHome, totalText } from "@moneymap/client/lib/money";
import { inWords } from "@moneymap/client/lib/words";
import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { saveEdits, useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances } from "../app/useReport";
import { ChangeHistory } from "../history/ChangeHistory";
import { Dialog } from "../ui/Dialog";
import { menuButtonOrMain } from "../ui/focus";
import { Count, GroupCard } from "../ui/GroupCard";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Stat } from "../ui/Stat";
import { toast } from "../ui/toast";
import { AccountForm } from "./AccountForm";
import { AccountRow } from "./AccountRow";
import { AddAccount } from "./AddAccount";

type Open =
  | { what: "add" }
  | { what: "menu"; id: string; anchor: Element }
  // As it was when the form opened, because someone else can change it meanwhile.
  | { what: "edit"; id: string; opened: Account }
  | { what: "disable" | "delete" | "history"; id: string };

const ALL = "all";
const JOINT = "joint";

export function AccountsPage() {
  const { client, people } = useHousehold();
  const navigate = useNavigate();
  const records = useHouseholdState((s) => s.records.account);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const home = useHomeCurrency();
  const balances = useBalances()?.accounts;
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
    const amounts: AmountInHome[] = [];
    for (const a of list) {
      const balance = balanceOf(a);
      if (!balance) return "…";
      const inHome = balance.home;
      amounts.push({
        cents: sign(a) * balance.amount,
        currency: a.currency,
        inHome: inHome === null ? null : sign(a) * inHome,
      });
    }
    return totalText(amounts, home);
  }
  const inOrder = (a: Account, b: Account) =>
    Number(Boolean(a.disabledOn)) - Number(Boolean(b.disabledOn)) ||
    Number(a.currency !== home) - Number(b.currency !== home) ||
    (balanceOf(b)?.amount ?? 0) - (balanceOf(a)?.amount ?? 0) ||
    a.name.localeCompare(b.name);

  async function save(edit: Edit, message: string) {
    close();
    if (await saveEdits(client, [edit])) toast(message);
  }
  const update = (a: Account, patch: Patch<"account">, message: string) =>
    save({ op: "update", kind: "account", id: a.id, patch }, message);

  function change(opened: Account, values: Omit<Account, "id" | "disabledOn">) {
    const changes = changesTo(opened, values);
    if (!changes) return close();
    const edit: Edit = { op: "update", kind: "account", id: opened.id, ...changes };
    void save(edit, `Saved ${values.name}`);
  }

  function menuOf(a: Account): MenuEntry[] {
    const ofAccount = { account: { keys: [a.id] } };
    const views: MenuEntry[] = [
      {
        label: "View transactions",
        icon: "list",
        onAction: () => void navigate({ to: "/transactions", state: { filters: ofAccount } }),
      },
      {
        label: "View transfers",
        icon: "transfer",
        onAction: () => void navigate({ to: "/transfers", state: { filters: ofAccount } }),
      },
    ];
    if (groupOf(a) === "investment") {
      views.push({
        label: "View trades",
        icon: "trending",
        onAction: () => void navigate({ to: "/investments", state: { filters: ofAccount } }),
      });
    }
    const history: MenuEntry = {
      label: "Change history",
      icon: "history",
      onAction: () => setOpen({ what: "history", id: a.id }),
    };
    if (!canEdit) return [...views, history];
    const edit: MenuEntry = {
      label: "Edit details",
      icon: "pencil",
      onAction: () => setOpen({ what: "edit", id: a.id, opened: a }),
    };
    if (!a.disabledOn) {
      return [
        ...views,
        edit,
        history,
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
      ...views,
      edit,
      history,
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
        {addButton("Add account")}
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
          <div className="stats stats-sum">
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
              note={
                <>
                  Before assets like your home · <Link to="/">see net worth</Link>
                </>
              }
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
                  badge={<Count>{rows.length}</Count>}
                  totalLabel={isOwed(group) ? "Total owed" : "Total"}
                  total={total(rows.filter((a) => !a.disabledOn))}
                >
                  <AccountsTable owed={isOwed(group)}>
                    {rows.map((a) => (
                      <AccountRow
                        key={a.id}
                        account={a}
                        balance={balanceOf(a)}
                        home={home}
                        onOpenMenu={(anchor) => setOpen({ what: "menu", id: a.id, anchor })}
                      />
                    ))}
                  </AccountsTable>
                </GroupCard>
              );
            })}
            {visible.length === 0 && (
              <div className="card empty-inline">
                {text || owner !== ALL
                  ? "No accounts match your filters. "
                  : "All accounts here are disabled."}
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
      {open?.what === "add" && <AddAccount onClose={close} />}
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
      {open?.what === "history" && chosen && (
        <ChangeHistory id={chosen.id} name={chosen.name} {...fromMenu} />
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

const AccountsTable = ({ owed, children }: { owed: boolean; children: ReactNode }) => (
  <div className="table-wrap">
    <table className="table accounts-table">
      <thead>
        <tr>
          <th>Account</th>
          <th className="col-type">Type</th>
          <th className="col-owner hide-md">Owner</th>
          <th className="num col-start hide-sm">{owed ? "Owed at start" : "Starting balance"}</th>
          <th className="num col-balance">{owed ? "Owed now" : "Current balance"}</th>
          <th className="col-actions">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);

interface DeleteDialogProps {
  account: Account;
  onDelete: () => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

function DeleteDialog({ account, onDelete, ...dialog }: DeleteDialogProps) {
  const { transaction, transfer, trade } = useHouseholdState((s) => s.records);
  const counted = [
    counts(
      [...transaction.values()].filter((t) => t.accountId === account.id).length,
      "transaction",
    ),
    counts(
      [...transfer.values()].filter((t) => t.fromId === account.id || t.toId === account.id).length,
      "transfer",
    ),
    counts([...trade.values()].filter((t) => t.accountId === account.id).length, "trade"),
  ].flat();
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
        {counted.length > 0 && (
          <>
            This also deletes its <strong>{inWords(counted)}</strong>.{" "}
          </>
        )}
        This can’t be undone.
      </p>
    </Dialog>
  );
}

const counts = (n: number, noun: string) => (n ? [`${n} ${noun}${n === 1 ? "" : "s"}`] : []);
