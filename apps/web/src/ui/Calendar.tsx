import { todayISO, WEEKDAYS } from "@moneymap/client/lib/dates";
import { createPortal } from "react-dom";
import {
  type CalendarState,
  type CalendarStep,
  type Cell,
  hasPage,
  pickDate,
  turnPage,
  VIEWS,
  zoomOut,
} from "./calendarState";
import { Icon } from "./Icon";

interface Props {
  value: string;
  state: CalendarState;
  onStep: (step: CalendarStep) => void;
}

// For a cell of a sheet, which keeps the focus.
export const CellCalendar = (props: Props) =>
  createPortal(
    <div className="menu date-pop cell-date-pop" role="dialog" aria-label="Choose a date">
      <Calendar {...props} />
    </div>,
    document.body,
  );

// Not right away, because a dialog around it takes focus back until the calendar's popover is set up. Leaves the buttons at
// the top alone, so that they can be pressed again.
const focusCell = (cell: HTMLElement | null) => {
  if (!cell || document.activeElement?.closest(".cal-head")) return;
  queueMicrotask(() => cell.focus({ preventScroll: true }));
};

interface CalendarProps extends Props {
  hasFocus?: boolean;
  canClear?: boolean;
}

export function Calendar({ value, state, onStep, hasFocus, canClear }: CalendarProps) {
  const { at, hasMoved, max } = state;
  const stop = hasFocus ? 0 : -1;
  const view = VIEWS[state.view];
  const today = todayISO();
  const has = (cell: Cell, date: string) => date !== "" && date >= cell.from && date <= cell.to;
  const turn = (n: number, label: string) => (
    <button
      type="button"
      className="icon-btn"
      tabIndex={stop}
      disabled={!hasPage(state, n)}
      aria-label={`${label} ${view.unit}`}
      onClick={() => onStep({ state: turnPage(state, n) })}
    >
      <Icon name={n < 0 ? "chevronLeft" : "chevronRight"} size={16} />
    </button>
  );

  return (
    <>
      <div className="cal-head">
        <button
          type="button"
          className="cal-title"
          tabIndex={stop}
          aria-live="polite"
          disabled={!view.up}
          title={view.up && `Choose a ${view.unit}`}
          onClick={() => onStep({ state: zoomOut(state) })}
        >
          {view.title(at)}
          {view.up && <Icon name="chevronDown" size={14} />}
        </button>
        {turn(-1, "Previous")}
        {turn(1, "Next")}
      </div>
      <div className={`cal-grid is-${state.view}`}>
        {state.view === "days" &&
          WEEKDAYS.map((day) => (
            <abbr key={day} className="cal-weekday" title={day}>
              {day.slice(0, 2)}
            </abbr>
          ))}
        {view.cells(at).map((cell) => (
          <button
            key={cell.from}
            ref={hasFocus && cell.date === at ? focusCell : undefined}
            type="button"
            className={[
              "cal-cell",
              cell.isOut && "is-out",
              has(cell, today) && "is-now",
              has(cell, value) && "is-on",
              !hasFocus && hasMoved && cell.date === at && "is-at",
            ]
              .filter(Boolean)
              .join(" ")}
            tabIndex={hasFocus && cell.date === at ? 0 : -1}
            disabled={max !== "" && cell.from > max}
            aria-label={cell.name}
            aria-pressed={has(cell, value)}
            aria-current={has(cell, today) ? "date" : undefined}
            onClick={() => onStep(pickDate(state, cell.date))}
          >
            {cell.label}
          </button>
        ))}
      </div>
      <div className="cal-foot">
        {(!max || today <= max) && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            tabIndex={stop}
            onClick={() => onStep({ chosen: today })}
          >
            Today
          </button>
        )}
        {canClear && value && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            tabIndex={stop}
            onClick={() => onStep({ chosen: "" })}
          >
            Clear
          </button>
        )}
      </div>
    </>
  );
}
