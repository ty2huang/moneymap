import {
  type CategoryBook,
  hasCustomOrder,
  makeBook,
  sortInUse,
} from "@moneymap/client/categories/book";
import {
  type CategoryValues,
  categoryEdits,
  countIn,
  customOrderEdits,
  newCategory,
  sortEdit,
} from "@moneymap/client/categories/edits";
import { type Move, orderEdits } from "@moneymap/client/categories/order";
import { canEditRecords } from "@moneymap/client/data/client";
import type { Category, CategorySort, Edit, Flow } from "@moneymap/client/data/model";
import { type ReactNode, useId, useState } from "react";
import { saveEdits, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { ChangeHistory } from "../history/ChangeHistory";
import { RecordDialog } from "../ui/Dialog";
import { mainButton, menuButton, menuButtonOrMain } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { announce, toast } from "../ui/toast";
import { CategoryForm } from "./CategoryForm";
import { type CategoryActions, CategoryList } from "./CategoryList";
import { setCollapsed, setView, useLook, withCollapsed } from "./look";
import { searchCategories } from "./search";

type Open =
  | { what: "add" }
  | { what: "menu"; id: string; anchor: Element; at?: { x: number; y: number } | undefined }
  // As it was when the form opened, because someone else can change it meanwhile.
  | { what: "edit"; id: string; opened: Category }
  | { what: "remove" | "history"; id: string }
  // Without a move, the sort in use becomes the custom order as it is.
  | { what: "replaceOrder"; move: Move | null };

const TYPES: { type: Flow; label: string }[] = [
  { type: "expense", label: "Expenses" },
  { type: "income", label: "Income" },
];
const SORTS: [CategorySort, string][] = [
  ["default", "Default order"],
  ["name", "A to Z"],
  ["custom", "Custom order"],
];
const VIEWS = [
  { value: "pills", label: "Pills", icon: "pills" },
  { value: "list", label: "List", icon: "list" },
] as const;
const SHOW_HIDDEN = "categories-show-hidden";
const NO_SEARCH = { q: "", collapsed: [] };

export function CategoriesPage() {
  const { client, me } = useHousehold();
  const epoch = useHouseholdState((s) => s.epoch);
  const records = useHouseholdState((s) => s.records);
  const isLive = useHouseholdState((s) => s.status === "live");
  const canEdit = useHouseholdState(canEditRecords);
  const { view, collapsed } = useLook();
  // What's found always starts open, whatever is closed without a search.
  const [search, setSearch] = useState<{ q: string; collapsed: string[] }>(NO_SEARCH);
  const [open, setOpen] = useState<Open | null>(null);
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [wantsHidden, setWantsHidden] = useState(false);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const sort = sortInUse(records, me.userId);
  const book = makeBook(records.category, sort);
  const hiddenCount = [...records.category.values()].filter((x) => x.hidden).length;
  const isShowingHidden = wantsHidden && hiddenCount > 0;
  const isSearching = search.q.trim() !== "";
  // A move during a search would also step over what isn't found, for the whole household.
  const canReorder = canEdit && !isSearching;
  const { categoriesOf, subsOf } = searchCategories(book, {
    q: search.q,
    isShowingHidden,
    addingTo,
  });
  const hasCustom = hasCustomOrder(records.category);
  const differs = orderEdits(book, records.category).length > 0;
  const chosen = open && "id" in open ? book.get(open.id) : undefined;
  const chosenId = open?.what === "replaceOrder" ? open.move?.id : chosen?.id;
  const fromMenu = { onClose: close, returnFocus: () => menuButtonOrMain(chosenId ?? "") };

  async function save(edits: Edit[], message?: ReactNode, tone?: "success" | "info") {
    if ((await saveEdits(client, edits, { allOrNothing: true })) && message) toast(message, tone);
  }

  function saveOrder(move: Move | null) {
    if (epoch !== client.epoch || !canEditRecords(client.store.getState())) return;
    close();
    const edits = customOrderEdits(book, records, me.userId, move);
    if (!edits.length) return;
    const item = move && book.get(move.id);
    if (item) announce(`Moved ${item.name}`);
    void save(edits, sort !== "custom" && "Saved as your household’s custom order");
  }
  // Asks before the order on screen replaces a different custom order.
  function wantOrder(move: Move | null) {
    if (epoch !== client.epoch || !canEditRecords(client.store.getState())) return;
    if (hasCustom && differs) setOpen({ what: "replaceOrder", move });
    else saveOrder(move);
  }

  function changeSearch(q: string) {
    setAddingTo(null);
    setSearch({ ...NO_SEARCH, q });
  }

  function setHidden(item: Category, hidden: boolean) {
    if (hidden && addingTo === item.id) setAddingTo(null);
    const name = <strong>{item.name}</strong>;
    const message = !hidden ? (
      <>{name} is visible again</>
    ) : wantsHidden ? (
      <>Hid {name}</>
    ) : (
      <>
        Hid {name}. Turn on <strong>Show hidden</strong> to bring it back.
      </>
    );
    const edit: Edit = { op: "update", kind: "category", id: item.id, patch: { hidden } };
    void save([edit], message, hidden ? "info" : "success");
  }

  function create(values: CategoryValues, parent: Category | null, message?: ReactNode): string {
    const edit = newCategory(book, values, parent?.id ?? null);
    void save([edit], message);
    return edit.id;
  }
  function add(values: CategoryValues) {
    close();
    const id = create(
      values,
      null,
      <>
        Added <strong>{values.name}</strong>. Now add its subcategories, if it needs any.
      </>,
    );
    setAddingTo(id);
    setSearch(NO_SEARCH);
  }
  function change(opened: Category, values: CategoryValues) {
    close();
    const edits = categoryEdits(opened, values);
    if (!edits.length) return;
    const message = (
      <>
        Saved <strong>{values.name}</strong>
      </>
    );
    void save(edits, message);
  }
  function remove(item: Category) {
    close();
    const message = (
      <>
        Removed <strong>{item.name}</strong>
      </>
    );
    void save([{ op: "delete", kind: "category", id: item.id }], message, "info");
  }

  function menuOf(item: Category): MenuEntry[] {
    const history: MenuEntry = {
      label: "Change history",
      icon: "history",
      onAction: () => setOpen({ what: "history", id: item.id }),
    };
    // Subcategories of a hidden category can't be changed until it's shown again.
    const parent = book.get(item.parentId);
    if (!canEdit || parent?.hidden) return [history];
    // Moves step over what isn't on screen.
    const siblings = parent ? subsOf(parent) : categoriesOf(item.type);
    const index = siblings.findIndex((x) => x.id === item.id);
    const previous = siblings[index - 1];
    const next = index < 0 ? undefined : siblings[index + 1];
    const isSideways = item.parentId !== null && view === "pills";
    const edit: MenuEntry = {
      label: item.parentId ? "Rename" : "Edit",
      icon: "pencil",
      onAction: () => setOpen({ what: "edit", id: item.id, opened: item }),
    };
    const removal: MenuEntry = {
      label: "Remove",
      icon: "trash",
      isDanger: true,
      onAction: () => setOpen({ what: "remove", id: item.id }),
    };
    const moves: MenuEntry[] = [
      {
        label: isSideways ? "Move left" : "Move up",
        icon: isSideways ? "arrowLeft" : "arrowUp",
        isDisabled: !previous,
        onAction: () => previous && wantOrder({ id: item.id, to: { before: previous.id } }),
      },
      {
        label: isSideways ? "Move right" : "Move down",
        icon: isSideways ? "arrowRight" : "arrowDown",
        isDisabled: !next,
        onAction: () => next && wantOrder({ id: item.id, to: { after: next.id } }),
      },
      { divider: "moves" },
    ];
    return [
      ...(item.builtin ? [] : [edit]),
      ...(canReorder ? moves : []),
      {
        label: item.hidden ? "Unhide" : "Hide",
        icon: item.hidden ? "eye" : "eyeOff",
        onAction: () => setHidden(item, !item.hidden),
      },
      history,
      ...(item.builtin ? [] : [removal]),
    ];
  }

  const actions: CategoryActions = {
    onOpenMenu: (id, anchor, at) => setOpen({ what: "menu", id, anchor, at }),
    onMove: (id, to) => wantOrder({ id, to }),
    onUnhide: (category) => setHidden(category, false),
    onAddSub: (category, name) => create({ name, type: category.type, icon: "" }, category),
    onAddingChange: setAddingTo,
    onCollapse: (ids, isCollapsed) =>
      isSearching
        ? setSearch({ ...search, collapsed: withCollapsed(search.collapsed, ids, isCollapsed) })
        : setCollapsed(ids, isCollapsed),
  };

  return (
    <>
      <PageHeader
        title="Categories"
        subtitle="How your household sorts its spending and income."
        canEdit={canEdit}
      >
        <button type="button" className="btn btn-primary" onClick={() => setOpen({ what: "add" })}>
          <Icon name="plus" size={16} /> Add category
        </button>
      </PageHeader>
      <div className="toolbar cat-toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input
            className="input"
            type="search"
            placeholder="Search categories"
            aria-label="Search categories"
            value={search.q}
            onChange={(e) => changeSearch(e.target.value)}
          />
        </div>
        <select
          className="select select-auto"
          disabled={!isLive}
          aria-label="Sort categories"
          value={sort}
          onChange={(e) => void save([sortEdit(me.userId, e.target.value as CategorySort)])}
        >
          {SORTS.map(([value, label]) => (
            <option key={value} value={value} disabled={value === "custom" && !hasCustom}>
              {label}
            </option>
          ))}
        </select>
        {canEdit && differs && (
          <button type="button" className="btn btn-ghost" onClick={() => wantOrder(null)}>
            Save as custom order
          </button>
        )}
        <span className="spacer" />
        {hiddenCount > 0 && (
          <label className="switch">
            <input
              id={SHOW_HIDDEN}
              type="checkbox"
              checked={isShowingHidden}
              onChange={(e) => setWantsHidden(e.target.checked)}
            />
            <span className="switch-track" aria-hidden="true" />
            <span>Show hidden ({hiddenCount})</span>
          </label>
        )}
        <div className="segmented segmented-icons" role="radiogroup" aria-label="View">
          {VIEWS.map(({ value, label, icon }) => (
            <label key={value} title={label}>
              <input
                type="radio"
                name="categories-view"
                aria-label={label}
                checked={view === value}
                onChange={() => setView(value)}
              />
              <span>
                <Icon name={icon} size={17} />
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="groups">
        {TYPES.map(({ type, label }) => {
          const rows = categoriesOf(type);
          if (isSearching && !rows.length) return null;
          const ids = rows.map((x) => x.id);
          const closed = isSearching ? search.collapsed : collapsed;
          const isAnyOpen = ids.some((id) => !closed.includes(id));
          return (
            <Section
              key={type}
              label={label}
              count={rows.filter((x) => !x.hidden).length}
              action={
                view === "list" &&
                rows.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`${isAnyOpen ? "Collapse" : "Expand"} all ${label.toLowerCase()} categories`}
                    onClick={() => actions.onCollapse(ids, isAnyOpen)}
                  >
                    {isAnyOpen ? "Collapse all" : "Expand all"}
                  </button>
                )
              }
            >
              {rows.length > 0 ? (
                <CategoryList
                  categories={rows}
                  book={book}
                  canEdit={canEdit}
                  canReorder={canReorder}
                  subsOf={subsOf}
                  view={view}
                  collapsed={closed}
                  addingTo={addingTo}
                  actions={actions}
                />
              ) : (
                <p className="pad-empty">All of these are hidden.</p>
              )}
            </Section>
          );
        })}
        {isSearching && !TYPES.some(({ type }) => categoriesOf(type).length) && (
          <div className="card empty-inline">
            No {hiddenCount > 0 && !isShowingHidden && "visible "}categories match your search.{" "}
            <button type="button" className="link" onClick={() => setSearch(NO_SEARCH)}>
              Clear search
            </button>
          </div>
        )}
      </div>
      {open?.what === "menu" && chosen && (
        <Menu
          label={`Actions for ${chosen.name}`}
          anchor={open.anchor}
          at={open.at}
          placement={chosen.parentId && view === "pills" ? "bottom start" : "bottom end"}
          entries={menuOf(chosen)}
          onClose={closeMenu}
          // Its button is gone once it's hidden.
          returnFocus={() => menuButton(chosen.id) ?? document.getElementById(SHOW_HIDDEN)}
        />
      )}
      {open?.what === "add" && (
        <CategoryForm
          item={null}
          book={book}
          onSave={add}
          onClose={close}
          returnFocus={() => document.querySelector<HTMLElement>(".add-sub input") ?? mainButton()}
        />
      )}
      {open?.what === "edit" && chosen && (
        <CategoryForm
          item={open.opened}
          book={book}
          onSave={(values) => change(open.opened, values)}
          {...fromMenu}
        />
      )}
      {open?.what === "history" && chosen && (
        <ChangeHistory id={chosen.id} name={book.pathOf(chosen.id)} {...fromMenu} />
      )}
      {open?.what === "remove" && chosen && (
        <RemoveDialog item={chosen} book={book} onRemove={() => remove(chosen)} {...fromMenu} />
      )}
      {open?.what === "replaceOrder" && (
        <RecordDialog
          title="Replace the custom order?"
          size="sm"
          submitLabel="Replace"
          onSubmit={() => saveOrder(open.move)}
          {...fromMenu}
        >
          <p className="confirm-text">
            {open.move ? (
              <>
                Moving <strong>{book.get(open.move.id)?.name}</strong> here makes the order you see
                now
              </>
            ) : (
              <>
                <strong>{sort === "name" ? "A to Z" : "The default order"}</strong> becomes
              </>
            )}{" "}
            the custom order for everyone in your household. The current one will be lost.
          </p>
        </RecordDialog>
      )}
    </>
  );
}

interface SectionProps {
  label: string;
  count: number;
  action: ReactNode;
  children: ReactNode;
}

function Section({ label, count, action, children }: SectionProps) {
  const id = useId();
  return (
    <section className="card" aria-labelledby={id}>
      <div className="group-header">
        <div className="group-title">
          <h2 id={id}>{label}</h2>
          <span className="count-pill">{count}</span>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

interface RemoveDialogProps {
  item: Category;
  book: CategoryBook;
  onRemove: () => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

function RemoveDialog({ item, book, onRemove, ...dialog }: RemoveDialogProps) {
  const subs = book.subsOf(item);
  const parent = book.get(item.parentId);
  const count = useHouseholdState((s) => countIn(item, book, s.records));
  return (
    <RecordDialog
      title={`Remove “${item.name}”?`}
      size="sm"
      submitLabel="Remove"
      isDanger
      onSubmit={onRemove}
      {...dialog}
    >
      <p className="confirm-text">
        {subs.length > 0 &&
          `Its ${subs.length === 1 ? "subcategory" : `${subs.length} subcategories`} (${subs
            .map((x) => x.name)
            .join(", ")}) will be removed too. `}
        {count === 0 ? (
          "No transactions use it."
        ) : (
          <>
            {count === 1 ? "The transaction" : `The ${count} transactions`} in it will{" "}
            {parent ? (
              <>
                stay in <strong>{parent.name}</strong>, without a subcategory.
              </>
            ) : (
              "become uncategorized."
            )}
          </>
        )}
      </p>
    </RecordDialog>
  );
}
