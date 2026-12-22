import { createPortal } from "react-dom";
import { todayISO, WEEKDAYS } from "../lib/dates";
import {
  type CalendarState,
  type CalendarStep,
  type Cell,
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

export function Calendar({ value, state, onStep }: Props) {
  const { at, hasMoved } = state;
  const view = VIEWS[state.view];
  const today = todayISO();
  const has = (cell: Cell, date: string) => date !== "" && date >= cell.from && date <= cell.to;
  const turn = (n: number, label: string) => (
    <button
      type="button"
      className="icon-btn"
      tabIndex={-1}
      aria-label={`${label} ${view.unit}`}
      onClick={() => onStep({ state: turnPage(state, n) })}
    >
      <Icon name={n < 0 ? "chevronLeft" : "chevronRight"} size={16} />
    </button>
  );

  return createPortal(
    <div className="menu date-pop" role="dialog" aria-label="Choose a date">
      <div className="cal-head">
        <button
          type="button"
          className="cal-title"
          tabIndex={-1}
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
            type="button"
            className={[
              "cal-cell",
              cell.isOut && "is-out",
              has(cell, today) && "is-now",
              has(cell, value) && "is-on",
              hasMoved && cell.date === at && "is-at",
            ]
              .filter(Boolean)
              .join(" ")}
            tabIndex={-1}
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
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          tabIndex={-1}
          onClick={() => onStep({ chosen: today })}
        >
          Today
        </button>
      </div>
    </div>,
    document.body,
  );
}
