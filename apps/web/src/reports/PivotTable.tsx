import { type Currency, money } from "@moneymap/client/lib/money";
import type { Months } from "@moneymap/client/lib/months";
import { type CSSProperties, type FocusEvent, type KeyboardEvent, useState } from "react";
import { Icon } from "../ui/Icon";
import {
  amountIn,
  columnsOf,
  type Pivot,
  type PivotColumn,
  type PivotRow,
  type PivotYear,
} from "./pivot";

// What's folded: the ids of rows, and the years changed from only the latest being open.
export interface Folds {
  rows: ReadonlySet<string>;
  years: ReadonlyMap<string, boolean>;
}
export const NO_FOLDS: Folds = { rows: new Set(), years: new Map() };

interface Props {
  pivot: Pivot;
  months: Months;
  home: Currency;
  caption: string;
  folds: Folds;
  onFold: (folds: Folds) => void;
  onOpen: (row: PivotRow, column: PivotColumn) => void;
}

const COLUMN_CLASS: Record<PivotColumn["kind"], string> = {
  month: "",
  firstMonth: "is-first",
  total: "is-total",
  latestTotal: "is-total is-latest",
  grandTotal: "is-grand",
};

const ARROWS: Record<string, [down: number, right: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const LEAST_YEAR_ROOM = 20;

// Marks whether columns are under the frozen totals (is-cut), and whether none of the latest year's
// months are beside its frozen total (is-apart). Starts at the latest months, with the last two in
// view.
function followScroll(box: HTMLElement | null) {
  if (!box) return;
  const mark = () => {
    box.classList.toggle("is-cut", box.scrollLeft + box.clientWidth < box.scrollWidth - 1);
    const again = box.querySelector(".pivot-year-again");
    const year = again?.previousElementSibling;
    const label = year?.querySelector<HTMLElement>(".pivot-fold");
    if (!again || !year || !label) return;
    const end = year.getBoundingClientRect().left + label.offsetWidth + LEAST_YEAR_ROOM;
    box.classList.toggle("is-apart", end > again.getBoundingClientRect().left);
  };
  const months = box.querySelectorAll<HTMLElement>("thead tr:last-child th:not(.is-total)");
  const from = months[Math.max(0, months.length - 2)];
  const names = box.querySelector<HTMLElement>("thead th")?.offsetWidth ?? 0;
  box.scrollLeft = from?.offsetLeft ? from.offsetLeft - names : box.scrollWidth;

  const resized = new ResizeObserver(mark);
  resized.observe(box);
  if (box.firstElementChild) resized.observe(box.firstElementChild);
  box.addEventListener("scroll", mark, { passive: true });
  return () => {
    resized.disconnect();
    box.removeEventListener("scroll", mark);
  };
}

export function PivotTable({ pivot, months, home, caption, folds, onFold, onOpen }: Props) {
  // The amount in the tab order. The arrow keys move between the others.
  const [tabStop, setTabStop] = useState("");
  const { years, columns } = columnsOf(
    months,
    (year, isLatest) => folds.years.get(year) ?? isLatest,
  );
  const listed = (rows: readonly PivotRow[], depth = 0): { row: PivotRow; depth: number }[] =>
    rows.flatMap((row) => [
      { row, depth },
      ...(folds.rows.has(row.id) ? [] : listed(row.rows, depth + 1)),
    ]);
  const rows = listed(pivot.sections);
  const foldable = pivot.sections.flatMap((section) =>
    section.rows.flatMap((row) => (row.rows.length ? [row.id] : [])),
  );
  const isAllOpen = foldable.every((id) => !folds.rows.has(id));

  function toggleRow(id: string) {
    const next = new Set(folds.rows);
    if (!next.delete(id)) next.add(id);
    onFold({ ...folds, rows: next });
  }
  function toggleAll() {
    const next = new Set(folds.rows);
    for (const id of foldable) {
      if (isAllOpen) next.add(id);
      else next.delete(id);
    }
    onFold({ ...folds, rows: next });
  }
  const toggleYear = ({ year, isOpen }: PivotYear) =>
    onFold({ ...folds, years: new Map(folds.years).set(year, !isOpen) });

  const placeOf = (r: number, c: number) => `${rows[r]?.row.id} ${columns[c]?.id}`;
  const isButton = ({ row }: { row: PivotRow }, column: PivotColumn) =>
    Boolean(row.drill) && amountIn(row, column) !== null;
  const places = rows.flatMap((at, r) =>
    columns.flatMap((column, c) => (isButton(at, column) ? [placeOf(r, c)] : [])),
  );
  const stop = places.includes(tabStop) ? tabStop : places[0];

  function move(e: KeyboardEvent<HTMLElement>) {
    const arrow = ARROWS[e.key];
    const { place } = (e.target as HTMLElement).dataset;
    if (!arrow || !place) return;
    e.preventDefault();
    let r = rows.findIndex(({ row }) => place.startsWith(`${row.id} `));
    let c = columns.findIndex((_, i) => placeOf(r, i) === place);
    for (;;) {
      r += arrow[0];
      c += arrow[1];
      if (!rows[r] || !columns[c]) return;
      const next = placeOf(r, c);
      const button = e.currentTarget.querySelector<HTMLElement>(
        `[data-place="${CSS.escape(next)}"]`,
      );
      if (button) return button.focus();
    }
  }
  function follow({ target }: FocusEvent<HTMLElement>) {
    const { place } = target.dataset;
    if (!place) return;
    setTabStop(place);
    if (target.matches(":focus-visible") && !target.closest(".is-latest, .is-grand")) {
      target.closest("td")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  const amounts = (row: PivotRow, r: number | null) =>
    columns.map((column, c) => {
      const amount = amountIn(row, column);
      const className = COLUMN_CLASS[column.kind];
      if (amount === null) return <td key={column.id} className={className} />;
      const text = money(amount, home, { whole: true });
      if (!row.drill || r === null) {
        return (
          <td key={column.id} className={className} title={money(amount, home)}>
            {text}
          </td>
        );
      }
      return (
        <td key={column.id} className={className}>
          <button
            type="button"
            className="pivot-value"
            tabIndex={placeOf(r, c) === stop ? 0 : -1}
            data-place={placeOf(r, c)}
            title={money(amount, home)}
            onClick={() => onOpen(row, column)}
          >
            {text}
          </button>
        </td>
      );
    });

  const heading = (column: PivotColumn) => (
    <th key={column.id} scope="col" className={COLUMN_CLASS[column.kind]}>
      {column.label}
    </th>
  );
  const foldAll = isAllOpen ? "Collapse all" : "Expand all";
  const corner = foldable.length > 0 && (
    <button
      type="button"
      className="pivot-all"
      aria-label={foldAll}
      title={foldAll}
      onClick={toggleAll}
    >
      <Icon name={isAllOpen ? "fold" : "unfold"} size={15} />
    </button>
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the amounts in it are the buttons
    <div className="pivot-scroll" ref={followScroll} onKeyDown={move} onFocus={follow}>
      <table
        className={`pivot ${years.length > 1 ? "has-grand" : ""} ${years.length ? "" : "is-month"}`}
      >
        <caption className="sr-only">{caption}</caption>
        <thead>
          {years.length ? (
            <>
              <tr>
                <th scope="col" rowSpan={2}>
                  Category{corner}
                </th>
                {years.map((year, i) => (
                  <YearHeading
                    key={year.year}
                    {...year}
                    isLatest={i === years.length - 1}
                    onToggle={() => toggleYear(year)}
                  />
                ))}
                {years.length > 1 && (
                  <th scope="col" rowSpan={2} className="is-grand">
                    Grand total
                  </th>
                )}
              </tr>
              <tr>{years.flatMap((year) => year.columns).map(heading)}</tr>
            </>
          ) : (
            <tr>
              <th scope="col">Category{corner}</th>
              {columns.map(heading)}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map(({ row, depth }, r) => {
            const isOpen = row.rows.length > 0 && !folds.rows.has(row.id);
            const label = (
              <span className="pivot-label" title={row.label}>
                {row.label}
              </span>
            );
            return (
              <tr key={row.id} className={`is-${row.level} ${isOpen ? "is-open" : ""}`}>
                <th scope="row" style={{ "--depth": depth } as CSSProperties}>
                  {row.rows.length ? (
                    <button
                      type="button"
                      className="pivot-fold"
                      aria-expanded={isOpen}
                      onClick={() => toggleRow(row.id)}
                    >
                      <Icon name="chevronRight" size={14} />
                      {label}
                    </button>
                  ) : (
                    <span className="pivot-fold">{label}</span>
                  )}
                </th>
                {amounts(row, r)}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              <span className="pivot-fold">{pivot.net.label}</span>
            </th>
            {amounts(pivot.net, null)}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

interface YearHeadingProps extends PivotYear {
  isLatest: boolean;
  onToggle: () => void;
}

// The latest year's total is frozen, so the heading above it is too. Its year shows once its months
// scroll away.
function YearHeading({ year, isOpen, columns, isLatest, onToggle }: YearHeadingProps) {
  const isSplit = isLatest && isOpen;
  return (
    <>
      <th
        scope="colgroup"
        colSpan={columns.length - (isSplit ? 1 : 0)}
        className={`pivot-year ${isLatest && !isOpen ? "is-latest" : ""}`}
      >
        <button type="button" className="pivot-fold" aria-expanded={isOpen} onClick={onToggle}>
          <Icon name="chevronRight" size={14} />
          {year}
        </button>
      </th>
      {isSplit && (
        <th scope="col" className="pivot-year-again is-latest">
          <span>{year}</span>
        </th>
      )}
    </>
  );
}
