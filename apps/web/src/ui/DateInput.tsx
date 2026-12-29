import { type KeyboardEvent, use, useRef, useState } from "react";
import { Popover } from "react-aria-components";
import { Calendar } from "./Calendar";
import { type CalendarState, type CalendarStep, calendarKey, openCalendar } from "./calendarState";
import { type ControlProps, RecordFieldsDisabled } from "./Dialog";
import { Icon } from "./Icon";
import { hasMouse } from "./media";

interface Props {
  field: ControlProps;
  value: string;
  max?: string;
  canClear?: boolean;
  onChange: (date: string) => void;
}

// The styles check the same two things. Elsewhere the browser's own picker is used.
const hasCalendar = () =>
  hasMouse() && CSS.supports("selector(::-webkit-calendar-picker-indicator)");
const isOpener = ({ key, altKey }: KeyboardEvent) =>
  key === " " || key === "F4" || (altKey && key === "ArrowDown");

export function DateInput({ field, value, max, canClear, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [calendar, setCalendar] = useState<CalendarState | null>(null);
  const disabled = use(RecordFieldsDisabled);
  if (disabled && calendar) setCalendar(null);
  const open = () => {
    if (!disabled) setCalendar(openCalendar(value, max));
  };

  function step(next: CalendarStep) {
    if (disabled || input.current?.matches(":disabled")) return;
    if (next !== "closed" && "state" in next) {
      setCalendar(next.state);
      return;
    }
    setCalendar(null);
    if (next !== "closed") onChange(next.chosen);
  }

  function onCalendarKey(e: KeyboardEvent) {
    const isOnCell = e.target instanceof Element && e.target.matches(".cal-cell");
    // The popover closes itself, and Enter presses the cell that has focus.
    if (!calendar || !isOnCell || e.altKey || e.key === "Escape" || e.key === "Enter") return;
    const next = calendarKey(calendar, e.key);
    if (!next) return;
    e.preventDefault();
    step(next);
  }

  return (
    <div className="date-field">
      <input
        {...field}
        ref={input}
        className="input"
        type="date"
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (!isOpener(e) || !hasCalendar()) return;
          e.preventDefault();
          open();
        }}
      />
      <button
        type="button"
        className="date-btn"
        aria-label="Open calendar"
        aria-expanded={calendar !== null}
        onClick={open}
      >
        <Icon name="calendar" size={16} />
      </button>
      {calendar && (
        <Popover
          className="menu date-pop"
          aria-label="Choose a date"
          triggerRef={input}
          placement="bottom start"
          offset={4}
          isOpen
          onOpenChange={(isOpen) => {
            if (!isOpen) setCalendar(null);
          }}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys are for the days in it */}
          <div onKeyDown={onCalendarKey}>
            <Calendar value={value} state={calendar} onStep={step} hasFocus canClear={canClear} />
          </div>
        </Popover>
      )}
    </div>
  );
}
