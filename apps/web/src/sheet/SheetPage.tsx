/*
 * A page of dated rows in a spreadsheet (Grid.tsx). Phones get a list by day and a form instead. It handles everything those
 * pages share: column filters, search, sorting, the blank row, undo, the row menu and the status bar.
 */
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useHousehold, useHouseholdState } from "../app/household";
import { dateOn, dateParts, todayISO } from "../lib/dates";
import { type Currency, money } from "../lib/money";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Tip } from "../ui/Tip";
import { announce, toast } from "../ui/toast";
import { PHONE, useMediaQuery } from "../ui/useMediaQuery";
import { type Arrangement, arrange, comparerOf } from "./arrange";
import { ColumnFilterPopup } from "./ColumnFilterPopup";
import { type DayItem, DayList } from "./DayList";
import { describeFilter, matchesFilter } from "./filters";
import { Grid, type GridHandle } from "./Grid";
import { includesMonth, startMonths } from "./months";
import type { Change, Column, ColumnFilter, Selection, SheetRow, Sort } from "./types";
import { leftText } from "./undoText";

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
const BY_DATE: Sort = { key: "date", dir: "asc" };
const NEWEST_FIRST: Sort = { key: "date", dir: "desc" };

interface View {
  q: string;
  filters: Readonly<Record<string, ColumnFilter>>;
  sort: Sort;
}

export interface SheetPageProps<R extends SheetRow, P extends object> {
  title: string;
  subtitle: string;
  /** What one row is, such as "transaction". */
  noun: string;
  columns: Column<R, P>[];
  rows: readonly R[];
  canEdit: boolean;
  /** Where the dates start, from the household's preferences. Null for all of them. */
  startFrom: string | null;
  /** The accounts a new row can use. */
  accountIds: string[];
  /** The key of the column with the row's account. */
  accountColumn: string;
  accountOf: (row: R) => string;
  searchIn: (row: R) => string[];
  makeBlank: (date: string, accountId: string) => R;
  /** Shows and saves the changes. Returns the ids of the rows it added, and why any changes were skipped. */
  onEdit: (changes: Change<R, P>[]) => { added: string[]; errors: string[] };
  onRemove: (rows: R[]) => void;
  /** What Duplicate copies. */
  copyOf: (row: R) => P;
  totals: (rows: R[]) => [label: string, value: string][];
  rowMenu: (row: R) => MenuEntry[];
  /** See Grid.tsx. */
  onOpen?: (row: R, key: string, typed: string | undefined) => boolean;
  /** For the list on phones. */
  itemOf: (row: R) => DayItem;
  /** The form on phones. onSaved: with the row's id, and what to say about it. */
  renderForm: (form: {
    row: R;
    onSaved: (id: string, message: string) => void;
    onRemove: () => void;
    onClose: () => void;
  }) => ReactNode;
  /** Shown instead, if there's no account to use yet. */
  notReady: ReactNode;
}

export function SheetPage<R extends SheetRow, P extends object>(props: SheetPageProps<R, P>) {
  const { title, noun, columns, rows, canEdit, onEdit, totals } = props;
  const { client, me, people } = useHousehold();
  const canUndo = useHouseholdState((s) => s.canUndo && s.status === "live");
  const canRedo = useHouseholdState((s) => s.canRedo && s.status === "live");
  const isPhone = useMediaQuery(PHONE);

  /* The dates everyone starts with. */
  const startFilter = (): ColumnFilter | null => {
    const months = startMonths(
      props.startFrom,
      rows.map((row) => row.date),
    );
    return months && { months };
  };
  const [view, setView] = useState<View>(() => {
    const date = startFilter();
    return { q: "", filters: date ? ({ date } as View["filters"]) : {}, sort: BY_DATE };
  });
  const [added, setAdded] = useState<readonly string[]>([]);
  const [selection, setSelection] = useState<Selection<R, P> | null>(null);
  const [filterMenu, setFilterMenu] = useState<Element | null>(null);
  const [openFilter, setOpenFilter] = useState<{ key: string; anchor: HTMLElement } | null>(null);
  const [rowMenu, setRowMenu] = useState<{
    rows: R[];
    anchor: Element;
    at: { x: number; y: number } | undefined;
  } | null>(null);
  const [formRow, setFormRow] = useState<R | null>(null);
  const [target, setTarget] = useState<string | null>(null); /* a row to go to once it's drawn */
  const grid = useRef<GridHandle>(null);
  const filterButton = useRef<HTMLButtonElement>(null);

  /* ---------- Filtering and sorting ---------- */

  const filtered = columns.filter((col) => view.filters[col.key]);
  const isFiltered = filtered.length > 0 || view.q.trim() !== "";

  /** except: a column whose own filter doesn't count. */
  function fits(row: R, { q, filters }: View = view, except?: string): boolean {
    const isIn = columns.every(({ key, filter: spec }) => {
      const filter = filters[key];
      return key === except || !filter || !spec || matchesFilter(spec, filter, row);
    });
    const text = q.trim().toLowerCase();
    return isIn && (!text || props.searchIn(row).some((s) => s.toLowerCase().includes(text)));
  }

  const phoneView = useMemo((): View => ({ ...view, sort: NEWEST_FIRST }), [view]);
  const shownView = isPhone ? phoneView : view;
  const { sort } = shownView;
  const sortColumn = columns.find((col) => col.key === sort.key);

  const [arrangement, setArrangement] = useState<(Arrangement<R> & { added: unknown }) | null>(
    null,
  );
  let current = arrangement;
  if (!current || current.rows !== rows || current.view !== shownView || current.added !== added) {
    const compare = comparerOf<R>(
      (row) => sortColumn?.sortBy(row) ?? null,
      sort.dir,
      sort.key === "date",
    );
    const rules = { fits: (row: R) => fits(row, shownView), compare, added };
    current = { ...arrange(current, rows, shownView, rules), added };
    setArrangement(current);
  }
  const { ids } = current;
  const shown = useMemo(() => {
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }, [ids, rows]);

  const offerToShow = (message: string, id: string) =>
    toast(message, "info", {
      label: "Show it",
      onClick() {
        setAdded([]);
        setView((v) => ({ ...v, q: "", filters: {} }));
        setTarget(id);
      },
    });

  /** Rows that were added despite the filters go now, with a message, unless the new filter is the reason. */
  function changeView(patch: Partial<View>) {
    const next = { ...view, ...patch };
    const hidden = shown.filter((row) => added.includes(row.id) && !fits(row) && !fits(row, next));
    const last = hidden.at(-1);
    if (last) {
      const message =
        hidden.length === 1
          ? `The ${noun} you added is hidden by your filters.`
          : `${hidden.length} ${noun}s you added are hidden by your filters.`;
      offerToShow(message, last.id);
    }
    setAdded([]);
    setView(next);
  }
  function setFilter(key: string, filter: ColumnFilter | null) {
    const { [key]: _, ...others } = view.filters;
    changeView({ filters: filter ? { ...others, [key]: filter } : others });
  }
  const clearFilters = () => {
    changeView({ q: "", filters: {} });
    grid.current?.focus();
  };

  function changeSort(key: string) {
    const first = columns.find((col) => col.key === key)?.isHighFirst ? "desc" : "asc";
    const other = first === "asc" ? "desc" : "asc";
    const isAgain = view.sort.key === key && view.sort.dir === first;
    changeView({ sort: { key, dir: isAgain ? other : first } });
  }

  /* The newest rows and the blank one are last, unless the sort says otherwise. */
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when what's shown is chosen anew
  useLayoutEffect(() => {
    grid.current?.jump(view.sort.key === "date" && view.sort.dir === "asc");
  }, [view, isPhone]);
  useEffect(() => {
    if (!target) return;
    setTarget(null);
    if (grid.current) {
      grid.current.goTo(target, "date");
      return;
    }
    const item = document.getElementById(`day-${target}`);
    item?.scrollIntoView({ block: "center" });
    item?.focus({ preventScroll: true });
  }, [target]);

  /* ---------- Rows ---------- */

  /** Starts from the date and account of the last row added, or of the newest one shown. The date is one the filter shows. */
  const blank = useMemo(() => {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const lastAdded = byId.get(added.at(-1) ?? "");
    let newest: R | undefined;
    for (const row of shown) if (!newest || row.date > newest.date) newest = row;
    const isUsable = (id: string) => props.accountIds.includes(id);
    const accountId =
      [
        ...[lastAdded, newest].flatMap((row) => (row ? [props.accountOf(row)] : [])),
        ...(view.filters[props.accountColumn]?.keys ?? []),
        ...props.accountIds,
      ].find(isUsable) ?? "";

    const months = view.filters.date?.months;
    const isIn = (date: string) => !months || includesMonth(months, date.slice(0, 7));
    let date = lastAdded?.date ?? todayISO();
    if (!isIn(date)) date = todayISO();
    if (!isIn(date)) {
      const last = months?.findLast((month) => month !== "current");
      if (last) {
        const [y, m] = dateParts(last);
        date = dateOn(y, m + 1, 0); /* the last day of the newest month being viewed */
      }
    }
    return props.makeBlank(date, accountId);
  }, [
    rows,
    added,
    shown,
    view,
    props.accountIds,
    props.accountColumn,
    props.accountOf,
    props.makeBlank,
  ]);

  const gridRows = useMemo(
    () => (canEdit && !isPhone ? [...shown, blank] : shown),
    [shown, blank, canEdit, isPhone],
  );

  function edit(changes: Change<R, P>[]) {
    const result = onEdit(changes);
    if (result.added.length) setAdded([...added, ...result.added]);
    return result;
  }

  function remove(removed: R[]) {
    props.onRemove(removed);
    const what = `${removed.length} ${noun}${removed.length === 1 ? "" : "s"}`;
    const it = removed.length === 1 ? "it" : "them";
    toast(
      <>
        Deleted {what}.
        {!isPhone && (
          <>
            {" "}
            <strong>{MOD}Z</strong> brings {it} back.
          </>
        )}
      </>,
      "info",
    );
    grid.current?.focus();
  }

  function duplicate(copied: R[]) {
    const result = edit(copied.map((row) => ({ row: blank, patch: props.copyOf(row) })));
    if (result.errors[0]) toast(result.errors[0], "error");
    const last = result.added.at(-1);
    if (last) setTarget(last);
  }

  async function step(isRedo: boolean) {
    const verb = isRedo ? "redo" : "undo";
    const done = isRedo ? "Redone" : "Undone";
    if (client.store.getState().status !== "live") {
      toast(`You can ${verb} once you’re connected to your home server again.`, "info");
      return;
    }
    const result = await (isRedo ? client.redo() : client.undo());
    if (!result) announce(`Nothing to ${verb}`);
    else if (!result.left.length) announce(done);
    else {
      const nameOf = (id: string | undefined) =>
        id === me.userId
          ? "you"
          : (people.find((p) => p.userId === id)?.name.split(" ")[0] ?? "someone");
      const start = result.done ? `${done}, except` : `Couldn’t ${verb}`;
      toast(`${start} ${leftText(result.left, nameOf)}`, "info");
    }
  }

  /* ---------- Parts of the page ---------- */

  const search = (
    <div className="search">
      <Icon name="search" size={16} />
      <input
        className="input"
        type="search"
        placeholder={`Search ${noun}s`}
        aria-label={`Search ${noun}s`}
        value={view.q}
        onChange={(e) => changeView({ q: e.target.value })}
      />
    </div>
  );
  /* Each filter in use, with a way to take it off. */
  const chips = (
    <div className="filter-chips">
      {filtered.map(({ key, label, filter: spec }) => {
        const text = spec ? describeFilter(spec, view.filters[key] ?? {}, rows) : "";
        return (
          <button
            key={key}
            type="button"
            className="filter-chip"
            aria-label={`Remove the filter ${label}: ${text}`}
            onClick={() => {
              setFilter(key, null);
              grid.current?.focus();
            }}
          >
            <span>
              {label}: <strong>{text}</strong>
            </span>
            <Icon name="x" size={13} />
          </button>
        );
      })}
      {filtered.length > 1 && (
        <button type="button" className="link" onClick={clearFilters}>
          Clear all
        </button>
      )}
    </div>
  );
  const sums = totals(shown).map(([label, value]) => (
    <span key={label}>
      <span className="muted">{label}</span> <strong>{value}</strong>
    </span>
  ));
  const noMatch = (
    <>
      No {noun}s match your filters.{" "}
      <button type="button" className="link" onClick={clearFilters}>
        Clear filters
      </button>
    </>
  );
  const historyButton = (isRedo: boolean) => {
    const label = isRedo ? "Redo" : "Undo";
    return (
      <button
        type="button"
        className="icon-btn"
        aria-label={label}
        title={`${label} (${MOD}${isRedo ? "Y" : "Z"})`}
        disabled={!(isRedo ? canRedo : canUndo)}
        onClick={() => {
          void step(isRedo);
          grid.current?.focus();
        }}
      >
        <Icon name={isRedo ? "redo" : "undo"} />
      </button>
    );
  };

  const isReady = props.accountIds.length > 0;
  const header = (
    <header className="page-header">
      <div className="page-heading">
        <h1>{title}</h1>
        <p>{props.subtitle}</p>
      </div>
      {canEdit && isReady && (
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => (isPhone ? setFormRow(blank) : grid.current?.goTo(blank.id, "date"))}
          >
            <Icon name="plus" size={16} /> Add {noun}
          </button>
        </div>
      )}
    </header>
  );
  const viewOnly = !canEdit && (
    <div className="callout callout-neutral">
      <Icon name="eye" size={16} />
      <span>
        You have <strong>view-only</strong> access. Ask an owner or editor if something needs
        changing.
      </span>
    </div>
  );

  const openColumn = columns.find((col) => col.key === openFilter?.key);
  const overlays = (
    <>
      {openFilter && openColumn?.filter && (
        <ColumnFilterPopup
          key={openFilter.key}
          label={openColumn.label}
          spec={openColumn.filter}
          filter={view.filters[openFilter.key]}
          preset={openColumn.filter.date ? startFilter() : null}
          rows={
            openColumn.filter.date ? rows : rows.filter((row) => fits(row, view, openColumn.key))
          }
          anchor={openFilter.anchor}
          onChange={(filter) => setFilter(openFilter.key, filter)}
          onClose={(returnFocus) => {
            setOpenFilter(null);
            if (returnFocus) openFilter.anchor.focus();
          }}
        />
      )}
      {filterMenu && (
        <Menu
          label="Filter by"
          anchor={filterMenu}
          onClose={() => setFilterMenu(null)}
          entries={columns
            .filter((col) => col.filter)
            .map((col) => ({
              label: col.label,
              isActive: Boolean(view.filters[col.key]),
              onAction() {
                const anchor = filterButton.current;
                if (anchor) setOpenFilter({ key: col.key, anchor });
              },
            }))}
        />
      )}
      {rowMenu && (
        <Menu
          label="Row actions"
          anchor={rowMenu.anchor}
          at={rowMenu.at}
          onClose={() => setRowMenu(null)}
          returnFocus={() => document.querySelector<HTMLElement>(".sheet")}
          entries={menuFor(rowMenu.rows)}
        />
      )}
      {formRow &&
        props.renderForm({
          row: formRow,
          onClose: () => setFormRow(null),
          onRemove() {
            setFormRow(null);
            remove([formRow]);
          },
          onSaved(id, message) {
            setFormRow(null);
            setSavedNote({ id, message });
          },
        })}
    </>
  );

  function menuFor(chosen: R[]): MenuEntry[] {
    const [only] = chosen;
    const isMany = chosen.length > 1;
    const what = isMany ? ` ${chosen.length} ${noun}s` : "";
    return [
      ...(only && !isMany ? props.rowMenu(only) : []),
      { label: `Duplicate${what}`, icon: "copy", onAction: () => duplicate(chosen) },
      "divider",
      { label: `Delete${what}`, icon: "trash", isDanger: true, onAction: () => remove(chosen) },
    ];
  }

  /* After the phone's form: says it's saved, or that the filters hide it. */
  const [savedNote, setSavedNote] = useState<{ id: string; message: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each saved form
  useEffect(() => {
    const row = savedNote && rows.find((x) => x.id === savedNote.id);
    if (!row || !savedNote) return;
    setSavedNote(null);
    if (fits(row)) toast(savedNote.message);
    else offerToShow(`${savedNote.message}, but your filters hide it.`, row.id);
  }, [savedNote]);

  const openFilterFor = useCallback((key: string, anchor: HTMLElement) => {
    setOpenFilter((now) => (now?.key === key ? null : { key, anchor }));
  }, []);

  if (!isReady && !rows.length) {
    return (
      <>
        {header}
        {viewOnly}
        {props.notReady}
      </>
    );
  }

  if (isPhone) {
    return (
      <>
        {header}
        {viewOnly}
        <div className="toolbar sheet-toolbar">
          {search}
          <button
            ref={filterButton}
            type="button"
            className="btn btn-secondary"
            aria-haspopup="menu"
            onClick={(e) => setFilterMenu(e.currentTarget)}
          >
            <Icon name="filter" size={16} /> Filter
          </button>
          {chips}
        </div>
        <div className="sheet-totals card">{sums}</div>
        {shown.length ? (
          <DayList rows={shown} itemOf={props.itemOf} onOpen={setFormRow} reveal={target} />
        ) : (
          <div className="card empty-inline">{isFiltered ? noMatch : `No ${noun}s yet.`}</div>
        )}
        {overlays}
      </>
    );
  }

  return (
    <div className="sheet-page">
      {header}
      {viewOnly}
      <div className="toolbar sheet-toolbar">
        {search}
        {chips}
        {canEdit && (
          <div className="sheet-tools">
            {historyButton(false)}
            {historyButton(true)}
            <Tip label="Spreadsheet shortcuts">
              {[
                ["Enter", "edits or saves a cell"],
                ["Tab", "moves right"],
                [`${MOD}C, ${MOD}V`, "work with Excel too"],
                ["Click a row number", "to select the row"],
              ].map(([key, text]) => (
                <span key={key} className="tip-row">
                  <strong>{key}</strong> {text}
                </span>
              ))}
            </Tip>
          </div>
        )}
      </div>
      <section className="card sheet-card" aria-label={title}>
        <div className="sheet-host">
          <Grid
            ref={grid}
            label={title}
            columns={columns}
            rows={gridRows}
            isReadOnly={!canEdit}
            sort={view.sort}
            isFiltered={(key) => Boolean(view.filters[key])}
            openFilter={openFilter?.key ?? null}
            onSort={changeSort}
            onFilter={openFilterFor}
            onEdit={(changes) => edit(changes).errors}
            onOpen={props.onOpen}
            onDeleteRows={remove}
            onMenu={(chosen, anchor, at) => setRowMenu({ rows: chosen, anchor, at })}
            onSelect={setSelection}
            onUndo={() => void step(false)}
            onRedo={() => void step(true)}
          />
        </div>
        {!shown.length && <p className="sheet-none">{isFiltered ? noMatch : `No ${noun}s yet.`}</p>}
        <footer className="sheet-status">
          <span>
            <SelectionText selection={selection} count={shown.length} noun={noun} />
          </span>
          <span className="sheet-totals">{sums}</span>
        </footer>
      </section>
      {overlays}
    </div>
  );
}

/** Adds up each currency on its own, as there are no exchange rates here yet. The household's own comes first. */
export function sumText(amounts: { cents: number; currency: Currency }[], home: Currency): string {
  const sums = new Map<Currency, number>([[home, 0]]);
  for (const { cents, currency } of amounts) {
    sums.set(currency, (sums.get(currency) ?? 0) + cents);
  }
  return [...sums]
    .filter(([currency, cents], _, all) => cents || (currency === home && all.every(([, c]) => !c)))
    .map(([currency, cents]) => money(cents, currency))
    .join(" + ");
}

/** Like a spreadsheet's status bar: how much is selected, and what it adds up to. */
function SelectionText<R, P>({
  selection,
  count,
  noun,
}: {
  selection: Selection<R, P> | null;
  count: number;
  noun: string;
}) {
  const home = useHouseholdState((s) => [...s.records.householdSettings.values()][0]?.currency);
  if (selection?.isWhole && selection.rows.length) {
    const { length } = selection.rows;
    return `${length} row${length === 1 ? "" : "s"} selected`;
  }
  if (selection && selection.cells > 1) {
    const [numeric, ...more] = selection.columns.filter((col) => col.cents);
    if (!numeric || more.length) return `${selection.cells} cells selected`;
    const amounts = selection.rows.flatMap((row) => numeric.cents?.(row) ?? []);
    return (
      <>
        {amounts.length} selected · Sum <strong>{sumText(amounts, home ?? "CAD")}</strong>
      </>
    );
  }
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
