import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, sumText } from "@moneymap/client/lib/money";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { ChangeHistory } from "../history/ChangeHistory";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Tip } from "../ui/Tip";
import { AddAccountFirst, type Needs } from "./AddAccountFirst";
import { ColumnFilterPopup } from "./ColumnFilterPopup";
import { type DayItem, DayList } from "./DayList";
import { describeFilter, filtersIn } from "./filters";
import { Grid } from "./Grid";
import { MOD } from "./messages";
import { DAY_LIST_STEP, type Popup, type SheetModel } from "./SheetModel";
import { rangeOf, rowsIn } from "./selection";
import type { SheetRow } from "./types";

interface FormProps<R> {
  row: R;
  onSaved: (id: string, message: string) => void;
  onRemove: () => void;
  onClose: () => void;
}

interface Props<R extends SheetRow, P extends object> {
  model: SheetModel<R, P>;
  title: string;
  subtitle: string;
  home: Currency;
  totals: (rows: R[]) => [label: string, value: string][];
  rowMenu: (row: R) => MenuEntry[];
  itemOf: (row: R) => DayItem;
  renderForm: (form: FormProps<R>) => ReactNode;
  needs: Needs;
}

const SHORTCUTS = [
  ["Enter", "edits or saves a cell"],
  ["Tab", "moves right"],
  [`${MOD}C, ${MOD}V`, "work with Excel too"],
  ["Click a row number", "to select the row"],
];

export function SheetPage<R extends SheetRow, P extends object>(props: Props<R, P>) {
  const { model, title, subtitle, home, totals, itemOf, needs } = props;
  const { noun } = model.source;
  const isPhone = useStore(model.store, (s) => s.isPhone);
  const { accountIds, canEdit, rows } = useStore(model.store, (s) => s.data);
  const isReady = accountIds.length >= needs.accounts;

  const header = (
    <PageHeader title={title} subtitle={subtitle} canEdit={canEdit}>
      {isReady && (
        <button type="button" className="btn btn-primary" onClick={() => model.addRow()}>
          <Icon name="plus" size={16} /> Add {noun}
        </button>
      )}
    </PageHeader>
  );

  if (!isReady && !rows.length) {
    return (
      <>
        {header}
        <AddAccountFirst {...needs} canEdit={canEdit} />
      </>
    );
  }
  if (isPhone) {
    return (
      <>
        {header}
        <div className="toolbar sheet-toolbar">
          <Search model={model} />
          <button
            type="button"
            className="btn btn-secondary"
            aria-haspopup="menu"
            onClick={(e) => model.open({ kind: "columns", anchor: e.currentTarget })}
          >
            <Icon name="filter" size={16} /> Filter
          </button>
          {canEdit && (
            <div className="sheet-tools">
              <HistoryButtons model={model} />
            </div>
          )}
          <FilterChips model={model} />
        </div>
        <div className="sheet-totals card">
          <Totals model={model} totals={totals} />
        </div>
        <Days model={model} itemOf={itemOf} />
        <OpenPopup {...props} />
      </>
    );
  }
  return (
    <div className="sheet-page">
      {header}
      <div className="toolbar sheet-toolbar">
        <Search model={model} />
        <FilterChips model={model} />
        {canEdit && (
          <div className="sheet-tools">
            <HistoryButtons model={model} />
            <Tip label="Spreadsheet shortcuts">
              {SHORTCUTS.map(([key, text]) => (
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
          <Grid label={title} model={model} />
        </div>
        <Nothing model={model} className="sheet-none" />
        <footer className="sheet-status">
          <span>
            <SelectionText model={model} home={home} />
          </span>
          <span className="sheet-totals">
            <Totals model={model} totals={totals} />
          </span>
        </footer>
      </section>
      <OpenPopup {...props} />
    </div>
  );
}

interface PartProps<R extends SheetRow, P extends object> {
  model: SheetModel<R, P>;
}

function Search<R extends SheetRow, P extends object>({ model }: PartProps<R, P>) {
  const q = useStore(model.store, (s) => s.view.q);
  const label = `Search ${model.source.noun}s`;
  return (
    <div className="search">
      <Icon name="search" size={16} />
      <input
        className="input"
        type="search"
        placeholder={label}
        aria-label={label}
        value={q}
        onChange={(e) => model.changeView({ q: e.target.value })}
      />
    </div>
  );
}

function FilterChips<R extends SheetRow, P extends object>({ model }: PartProps<R, P>) {
  const { filters } = useStore(model.store, (s) => s.view);
  const data = useStore(model.store, (s) => s.data);
  const filtered = filtersIn(data).filter(({ key }) => filters[key]);
  return (
    <div className="filter-chips">
      {filtered.map(({ key, label, filter: spec }) => {
        const text = spec ? describeFilter(spec, filters[key] ?? {}, data.rows) : "";
        return (
          <button
            key={key}
            type="button"
            className="filter-chip"
            aria-label={`Remove the filter ${label}: ${text}`}
            onClick={() => {
              model.setFilter(key, null);
              model.screen.focus();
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
        <button type="button" className="link" onClick={() => model.clearFilters()}>
          Clear all
        </button>
      )}
    </div>
  );
}

function HistoryButtons<R extends SheetRow, P extends object>({ model }: PartProps<R, P>) {
  const isLive = useHouseholdState((s) => s.status === "live");
  const { sheet, undo, redo } = model.source;
  const canUndo = useHouseholdState((s) => s.canUndo.includes(sheet));
  const canRedo = useHouseholdState((s) => s.canRedo.includes(sheet));
  const buttonFor = (label: string, icon: "undo" | "redo", key: string, isOn: boolean) => (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      title={`${label} (${MOD}${key})`}
      disabled={!isOn}
      onClick={() => {
        void (icon === "undo" ? undo() : redo());
        model.screen.focus();
      }}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <>
      {buttonFor("Undo", "undo", "Z", isLive && canUndo)}
      {buttonFor("Redo", "redo", "Y", isLive && canRedo)}
    </>
  );
}

function Totals<R extends SheetRow, P extends object>({
  model,
  totals,
}: Pick<Props<R, P>, "model" | "totals">) {
  const shown = useStore(model.store, (s) => s.shown);
  return totals(shown).map(([label, value]) => (
    <span key={label}>
      <span className="muted">{label}</span> <strong>{value}</strong>
    </span>
  ));
}

function Nothing<R extends SheetRow, P extends object>({
  model,
  className,
}: PartProps<R, P> & { className: string }) {
  const isEmpty = useStore(model.store, (s) => !s.shown.length);
  const { q, filters } = useStore(model.store, (s) => s.view);
  const { noun } = model.source;
  if (!isEmpty) return null;
  if (!q.trim() && !Object.keys(filters).length) {
    return <div className={className}>No {noun}s yet.</div>;
  }
  return (
    <div className={className}>
      No {noun}s match your filters.{" "}
      <button type="button" className="link" onClick={() => model.clearFilters()}>
        Clear filters
      </button>
    </div>
  );
}

function Days<R extends SheetRow, P extends object>({
  model,
  itemOf,
}: Pick<Props<R, P>, "model" | "itemOf">) {
  const shown = useStore(model.store, (s) => s.shown);
  const limit = useStore(model.store, (s) => s.dayLimit);
  if (!shown.length) return <Nothing model={model} className="card empty-inline" />;
  return (
    <DayList
      rows={shown}
      itemOf={itemOf}
      limit={limit}
      onShowMore={() => model.set({ dayLimit: limit + DAY_LIST_STEP })}
      onOpen={(row) => model.open({ kind: "form", row })}
    />
  );
}

function SelectionText<R extends SheetRow, P extends object>({
  model,
  home,
}: Pick<Props<R, P>, "model" | "home">) {
  const { selected, rows, shown, data } = useStore(model.store);
  const { noun } = model.source;
  const { r1, r2, c1, c2 } = rangeOf(selected);
  const chosen = rowsIn(selected, rows);
  if (selected.isWhole && chosen.length) {
    return `${chosen.length} row${chosen.length === 1 ? "" : "s"} selected`;
  }
  const cells = rows.length ? (r2 - r1 + 1) * (c2 - c1 + 1) : 0;
  if (cells > 1) {
    const [numeric, ...more] = data.columns.slice(c1, c2 + 1).filter((col) => col.cents);
    if (!numeric || more.length) return `${cells} cells selected`;
    const amounts = chosen.flatMap((row) => numeric.cents?.(row) ?? []);
    return (
      <>
        {amounts.length} selected · Sum <strong>{sumText(amounts, home)}</strong>
      </>
    );
  }
  return `${shown.length} ${noun}${shown.length === 1 ? "" : "s"}`;
}

function OpenPopup<R extends SheetRow, P extends object>(props: Props<R, P>) {
  const { model, rowMenu, itemOf, renderForm } = props;
  const { popup, view, data } = useStore(model.store);
  if (!popup) return null;
  const close = () => model.close(popup);

  if (popup.kind === "filter") {
    const column = data.columns.find((col) => col.key === popup.key);
    if (!column?.filter) return null;
    const isDate = Boolean(column.filter.date);
    return (
      <ColumnFilterPopup
        key={popup.key}
        label={column.label}
        spec={column.filter}
        filter={view.filters[popup.key]}
        preset={popup.key === "date" ? model.startFilter() : null}
        rows={
          isDate
            ? data.rows
            : data.rows.filter((row) => model.fits(row, view, { except: popup.key }))
        }
        anchor={popup.anchor}
        onChange={(filter) => model.setFilter(popup.key, filter)}
        onClose={close}
      />
    );
  }
  if (popup.kind === "columns") {
    return (
      <Menu
        label="Filter by"
        anchor={popup.anchor}
        onClose={close}
        entries={data.columns
          .filter((col) => col.filter)
          .map((col) => ({
            label: col.label,
            isActive: Boolean(view.filters[col.key]),
            onAction: () => model.open({ kind: "filter", key: col.key, anchor: popup.anchor }),
          }))}
      />
    );
  }
  if (popup.kind === "actions") {
    return (
      <Menu
        label="Row actions"
        anchor={popup.anchor}
        at={popup.at}
        onClose={close}
        returnFocus={theSheet}
        entries={actionsFor(model, popup, rowMenu)}
      />
    );
  }
  if (popup.kind === "history") {
    const { row } = popup;
    return (
      <ChangeHistory
        id={row.id}
        name={`${itemOf(row).title} · ${fmtDate(row.date)}`}
        onClose={close}
        returnFocus={theSheet}
      />
    );
  }
  return renderForm({
    row: popup.row,
    onClose: close,
    onRemove() {
      close();
      model.remove([popup.row]);
    },
    onSaved(id, message) {
      close();
      model.noteSaved(id, message);
    },
  });
}

const theSheet = () => document.querySelector<HTMLElement>(".sheet");

function actionsFor<R extends SheetRow, P extends object>(
  model: SheetModel<R, P>,
  { rows }: Extract<Popup<R>, { kind: "actions" }>,
  rowMenu: (row: R) => MenuEntry[],
): MenuEntry[] {
  const [only] = rows;
  const isMany = rows.length > 1;
  const history: MenuEntry[] =
    only && !isMany
      ? [
          {
            label: "Change history",
            icon: "history",
            onAction: () => model.open({ kind: "history", row: only }),
          },
        ]
      : [];
  if (!model.state.data.canEdit) return history;
  const what = isMany ? ` ${rows.length} ${model.source.noun}s` : "";
  return [
    ...(only && !isMany ? rowMenu(only) : []),
    { label: `Duplicate${what}`, icon: "copy", onAction: () => model.duplicate(rows) },
    ...history,
    { divider: "delete" },
    {
      label: `Delete${what}`,
      icon: "trash",
      isDanger: true,
      onAction: () => model.remove(rows),
    },
  ];
}
