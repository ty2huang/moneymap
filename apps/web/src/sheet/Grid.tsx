import { groupBy } from "@moneymap/client/lib/groupBy";
import { firstName } from "@moneymap/client/lib/words";
import { colorOf } from "@moneymap/client/look/people";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { type CSSProperties, Fragment, memo, type ReactNode, useState } from "react";
import { useStore } from "zustand";
import { type Other, peopleIn, useOthers } from "../app/useOthers";
import { Icon } from "../ui/Icon";
import { Tip } from "../ui/Tip";
import { CellEditor } from "./CellEditor";
import { cellId, EDGE_WIDTH, GridController, ROW_HEIGHT } from "./GridController";
import { type SheetModel, startsAtEnd } from "./SheetModel";
import { rangeOf } from "./selection";
import type { Column, SheetRow, Sort } from "./types";

// The row number and the menu.
const EDGES = 2;

interface Props<R extends SheetRow, P extends object> {
  label: string;
  model: SheetModel<R, P>;
}

export function Grid<R extends SheetRow, P extends object>({ label, model }: Props<R, P>) {
  const [controller] = useState(() => new GridController(model));
  const { data, rows, view, popup, selected, editing, isFilling } = useStore(model.store);
  const { columns, canEdit } = data;
  const { cur } = selected;
  const others = groupBy(useOthers(), (other) => other.recordId);

  const editingRow = editing ? rows.findIndex((row) => row.id === editing.id) : -1;
  const kept = [cur.r, editingRow];
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => controller.box,
    initialOffset: () => (startsAtEnd(view) ? rows.length * ROW_HEIGHT : 0),
    estimateSize: () => ROW_HEIGHT,
    getItemKey: (i) => rows[i]?.id ?? i,
    overscan: 12,
    useFlushSync: false,
    // The active and edited rows stay in the page when out of sight, to keep what's being typed
    // and for screen readers.
    rangeExtractor: (range) => {
      const shown = defaultRangeExtractor(range);
      const extra = kept.filter((i) => i >= 0 && i < rows.length && !shown.includes(i));
      return extra.length ? [...new Set([...shown, ...extra])].sort((a, b) => a - b) : shown;
    },
  });

  const g = rangeOf(selected);
  const flexible = columns.find((col) => col.isFlexible);
  const minWidth = EDGES * EDGE_WIDTH + columns.reduce((sum, col) => sum + col.width, 0);
  const isMany = g.r1 !== g.r2 || g.c1 !== g.c2;
  const active = rows[cur.r];
  const hasHandle = canEdit && !editing && !selected.isWhole && !rows[g.r2]?.isNew;
  const span = columns.length + EDGES;
  const openFilter = popup?.kind === "filter" ? popup.key : null;

  const editingColumn = editing ? columns[editing.c] : undefined;
  let drawnTo = 0;
  const body = virtualizer.getVirtualItems().map((item) => {
    const row = rows[item.index];
    if (!row) return null;
    const r = item.index;
    const gap = item.start - drawnTo;
    drawnTo = item.end;
    const isIn = r >= g.r1 && r <= g.r2;
    return (
      <Fragment key={row.id}>
        {gap > 0 && <Gap height={gap} span={span} />}
        <Row
          row={row}
          index={r}
          columns={columns as unknown as Column<SheetRow, object>[]}
          from={isIn ? g.c1 : -1}
          to={isIn ? g.c2 : -1}
          isMany={isMany}
          others={others.get(row.id)}
          activeColumn={r === cur.r ? cur.c : -1}
          handleColumn={hasHandle && r === g.r2 && (r > g.r1 || !isFilling) ? g.c2 : -1}
          editor={
            editing && editingColumn && r === editingRow ? (
              <CellEditor
                key={`${editing.id} ${editing.c}`}
                controller={controller}
                row={row}
                column={editingColumn}
                draft={editing.draft}
              />
            ) : null
          }
        />
      </Fragment>
    );
  });

  return (
    <div className="sheet-scroll" ref={controller.attach}>
      <table
        className="sheet"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a grid is a table with selectable cells, see https://www.w3.org/WAI/ARIA/apg/patterns/grid/
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-multiselectable="true"
        aria-readonly={!canEdit}
        aria-rowcount={rows.length + 1}
        aria-activedescendant={active ? cellId(active, columns[cur.c]) : undefined}
        style={{ minWidth }}
        onKeyDown={controller.onKeyDown}
        onPointerDown={controller.onPointerDown}
        onMouseDown={controller.onMouseDown}
        onDoubleClick={controller.onDoubleClick}
        onClick={controller.onClick}
        onContextMenu={controller.onContextMenu}
      >
        <colgroup>
          <col style={{ width: EDGE_WIDTH }} />
          {columns.map((col) => (
            <col key={col.key} style={col === flexible ? undefined : { width: col.width }} />
          ))}
          <col style={{ width: EDGE_WIDTH }} />
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            <th className="sheet-num">
              <span className="sr-only">Row</span>
            </th>
            {columns.map((col) => (
              <Heading
                key={col.key}
                column={col}
                dir={view.sort.key === col.key ? view.sort.dir : null}
                isFiltered={Boolean(view.filters[col.key])}
                isFilterOpen={openFilter === col.key}
                onSort={() => controller.onSort(col.key)}
                onFilter={(anchor) => controller.onFilter(col.key, anchor)}
              />
            ))}
            <th className="sheet-end">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {body}
          {drawnTo < rows.length * ROW_HEIGHT && (
            <Gap height={rows.length * ROW_HEIGHT - drawnTo} span={span} />
          )}
        </tbody>
      </table>
    </div>
  );
}

function Gap({ height, span }: { height: number; span: number }) {
  return (
    <tr className="sheet-gap">
      <td colSpan={span} style={{ height }} />
    </tr>
  );
}

interface HeadingProps {
  column: { key: string; label: string; isNumeric?: boolean; help?: ReactNode; filter?: unknown };
  dir: Sort["dir"] | null;
  isFiltered: boolean;
  isFilterOpen: boolean;
  onSort: () => void;
  onFilter: (anchor: HTMLElement) => void;
}
function Heading({ column, dir, isFiltered, isFilterOpen, onSort, onFilter }: HeadingProps) {
  const { key, label, isNumeric, help, filter } = column;
  return (
    <th
      scope="col"
      className={isNumeric ? "num" : ""}
      aria-sort={dir ? (dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <div className="sheet-th">
        <button type="button" className="sheet-sort" onClick={onSort}>
          {label}
          {dir && <Icon name={dir === "asc" ? "arrowUp" : "arrowDown"} size={12} />}
        </button>
        {help && (
          <Tip className="sheet-help" label={`About ${label}`} iconSize={14}>
            {help}
          </Tip>
        )}
        {Boolean(filter) && (
          <button
            type="button"
            className={`sheet-filter ${isFiltered ? "is-on" : ""}`}
            data-filter={key}
            aria-haspopup="dialog"
            aria-expanded={isFilterOpen}
            aria-label={`Filter by ${label}${isFiltered ? ", on" : ""}`}
            onClick={(e) => onFilter(e.currentTarget)}
          >
            <Icon name={isFiltered ? "filter" : "chevronDown"} size={14} />
          </button>
        )}
      </div>
    </th>
  );
}

interface RowProps {
  row: SheetRow;
  index: number;
  columns: Column<SheetRow, object>[];
  from: number;
  to: number;
  isMany: boolean;
  activeColumn: number;
  handleColumn: number;
  // The other people who are on this row.
  others: Other[] | undefined;
  editor: ReactNode;
}
const Row = memo(function Row(props: RowProps) {
  const { row, index, columns, from, to, isMany, activeColumn, handleColumn } = props;
  const { others, editor } = props;
  const n = index + 1;
  const isOnRow = ({ column }: Other) => !columns.some(({ key }) => key === column);
  return (
    <tr className={row.isNew ? "is-new" : ""} data-index={index} aria-rowindex={n + 1}>
      <th scope="row" className={`sheet-num ${from >= 0 ? "is-active" : ""}`}>
        <span aria-hidden="true">{row.isNew ? <Icon name="plus" size={14} /> : n}</span>
        <span className="sr-only">{row.isNew ? "New row" : `Row ${n}`}</span>
        <Others others={others?.filter(isOnRow)} />
      </th>
      {columns.map((col, c) => {
        const isIn = c >= from && c <= to;
        const classes = [
          col.isNumeric && "num",
          isIn && isMany && "in-range",
          c === activeColumn && "is-active",
        ];
        return (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: cells in a grid can be selected, see https://www.w3.org/WAI/ARIA/apg/patterns/grid/
          <td
            key={col.key}
            id={cellId(row, col)}
            className={classes.filter(Boolean).join(" ")}
            aria-selected={isIn}
          >
            <div className="cell">{col.render(row)}</div>
            <Others others={others?.filter(({ column }) => column === col.key)} />
            {c === activeColumn && editor}
            {c === handleColumn && <span className="fill-handle" />}
          </td>
        );
      })}
      <td className="sheet-end">
        {!row.isNew && (
          <button
            type="button"
            className="icon-btn"
            tabIndex={-1}
            data-row-menu
            aria-label={`Actions for row ${n}`}
            aria-haspopup="menu"
          >
            <Icon name="more" size={16} />
          </button>
        )}
      </td>
    </tr>
  );
});

function Others({ others = [] }: { others: Other[] | undefined }) {
  const people = peopleIn(others);
  const [first] = people;
  if (!first) return null;
  return (
    <span
      className="sheet-other"
      style={{ "--av": colorOf(first) } as CSSProperties}
      aria-hidden="true"
    >
      <span className="sheet-other-name">{people.map(firstName).join(", ")}</span>
    </span>
  );
}
