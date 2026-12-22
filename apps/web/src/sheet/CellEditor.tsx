/* What a cell turns into while it's being edited: a box to type in, with a dropdown or a calendar if its column has one. */
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { parseDate } from "../lib/dates";
import { Calendar } from "../ui/Calendar";
import { Icon } from "../ui/Icon";
import { hasMouse } from "../ui/useMediaQuery";
import type { Column, Option } from "./types";

export interface EditorHandle {
  /** Saves what's typed. False if it can't be used: then onFail gets the reason and the editor stays open. */
  commit: (onFail?: (error: string) => void) => boolean;
}

interface Props<R, P> {
  row: R;
  column: Column<R, P>;
  /** The key that opened it, which replaces what was there. */
  typed: string | undefined;
  /** Saves a change and closes the editor. Returns the reason if it can't. */
  onSave: (patch: P | null) => string | undefined;
  onCancel: () => void;
  /** After a key saved it. */
  onLeave: (move: "stay" | "next" | "previous" | "up" | "down") => void;
  /** Focus went elsewhere. */
  onBlur: () => void;
  ref: RefObject<EditorHandle | null>;
}

/** Best match first: the start of the name, then the start of a word, then anywhere. */
function rank(label: string, q: string): number {
  const text = label.toLowerCase();
  if (text.startsWith(q)) return 0;
  if (text.split(/[\s&-]+/).some((word) => word.startsWith(q))) return 1;
  return text.includes(q) ? 2 : -1;
}

export function CellEditor<R extends { isNew?: boolean }, P>(props: Props<R, P>) {
  const { row, column, typed, onSave, onCancel, onLeave, onBlur, ref } = props;
  const [text, setText] = useState(() => typed ?? (column.editText ?? column.text)(row));
  const [isDirty, setIsDirty] = useState(typed !== undefined);
  /* Whether the highlighted option was chosen with the arrow keys, rather than being the best match. */
  const [isPicked, setIsPicked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasCalendar, setHasCalendar] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const calendarButton = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  const [all] = useState(() => column.options?.(row) ?? []);
  const q = isDirty ? text.trim().toLowerCase() : "";
  const options = useMemo(() => {
    const found = q
      ? all
          .map((option) => ({ option, rank: rank(option.label, q) }))
          .filter((x) => x.rank >= 0)
          .sort((a, b) => a.rank - b.rank)
          .map((x) => x.option)
      : all.filter((x) => !x.isSearchOnly);
    return column.isFree ? found.slice(0, 8) : found;
  }, [all, q, column.isFree]);
  const first = () => {
    if (column.isFree) return -1;
    if (q) return options.length ? 0 : -1;
    return isDirty ? -1 : options.findIndex((x) => x.isCurrent);
  };
  const [picked, setPicked] = useState(-1);
  const at = isPicked ? picked : first();

  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    if (typed === undefined) input.current?.select();
  }, [typed]);

  function commit(onFail: (error: string) => void = setError, option?: Option<P>): boolean {
    const value = text.trim();
    const chosen = option ?? options[at];
    let patch: P | null = null;
    let problem: string | undefined;
    if (chosen && (option || isPicked || (value && isDirty && !column.isFree))) {
      patch = chosen.patch;
    } else if (isDirty && value) {
      const result = column.parse(value, row, { signed: false, given: [] });
      if ("patch" in result) patch = result.patch;
      else problem = result.error;
    } else if (isDirty && !row.isNew) {
      patch = column.clear(row);
      if (!patch) problem = column.required;
    }
    problem ??= onSave(patch);
    if (problem) onFail(problem);
    return !problem;
  }
  useImperativeHandle(ref, () => ({ commit }));

  const chooseDate = (date: string) => {
    setHasCalendar(false);
    const result = column.parse(date, row, { signed: false, given: [] });
    if ("patch" in result) {
      const problem = onSave(result.patch);
      if (problem) setError(problem);
      else onLeave("stay");
    }
  };

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    const leave = (move: Parameters<typeof onLeave>[0]) => {
      e.preventDefault();
      if (commit()) onLeave(move);
    };
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === "Enter") leave("stay");
    else if (e.key === "Tab") leave(e.shiftKey ? "previous" : "next");
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const step = e.key === "ArrowDown" ? 1 : -1;
      if (options.length && !error) {
        e.preventDefault();
        const next = at < 0 && step < 0 ? options.length - 1 : at + step;
        setPicked((next + options.length) % options.length);
        setIsPicked(true);
      } else if (typed !== undefined && !error) leave(step > 0 ? "down" : "up");
    }
  }

  const isList = Boolean(column.options);
  const hasOptions = isList && !error && options.length > 0;
  const note = error ?? (q ? "No match" : (column.none ?? "Nothing to choose from"));
  return (
    <div
      ref={box}
      className={`cell-editor ${column.isNumeric ? "num" : ""}`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <input
        ref={input}
        type="text"
        className={`cell-input ${error ? "is-invalid" : ""}`}
        autoComplete="off"
        spellCheck={false}
        aria-label={column.label}
        aria-invalid={Boolean(error)}
        {...(isList && {
          role: "combobox",
          "aria-autocomplete": "list" as const,
          "aria-expanded": hasOptions,
          "aria-controls": "sheet-pop",
          "aria-activedescendant": hasOptions && at >= 0 ? `sheet-option-${at}` : undefined,
        })}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setIsDirty(true);
          setIsPicked(false);
          setError(null);
          setHasCalendar(false);
        }}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          /* Not when only the window lost focus. */
          if (document.activeElement !== e.currentTarget) onBlur();
        }}
      />
      {column.isDate && (
        <>
          <button
            ref={calendarButton}
            type="button"
            className="cell-cal"
            tabIndex={-1}
            aria-label="Open calendar"
            aria-expanded={hasCalendar}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (hasMouse()) {
                setHasCalendar(!hasCalendar);
                return;
              }
              if (picker.current) picker.current.value = parseDate(text) ?? column.text(row);
              picker.current?.showPicker?.();
            }}
          >
            <Icon name="calendar" size={15} />
          </button>
          <input
            ref={picker}
            type="date"
            className="cell-date"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => e.target.value && chooseDate(e.target.value)}
          />
        </>
      )}
      {hasCalendar && box.current && (
        <Calendar
          anchor={box.current}
          button={calendarButton}
          value={parseDate(text) ?? column.text(row)}
          keepFocus
          onChoose={chooseDate}
          onClose={() => setHasCalendar(false)}
        />
      )}
      {(error || hasOptions || (isList && !column.isFree)) && (
        <CellPop anchor={box}>
          {hasOptions ? (
            <Options
              label={column.label}
              options={options}
              at={at}
              isSearching={q !== ""}
              onChoose={(option) => {
                if (commit(undefined, option)) onLeave("stay");
              }}
            />
          ) : (
            <p
              className={`sheet-pop-note ${error ? "is-error" : ""}`}
              role={error ? "alert" : undefined}
            >
              {note}
            </p>
          )}
        </CellPop>
      )}
    </div>
  );
}

interface OptionsProps<P> {
  label: string;
  options: Option<P>[];
  at: number;
  isSearching: boolean;
  onChoose: (option: Option<P>) => void;
}
function Options<P>({ label, options, at, isSearching, onChoose }: OptionsProps<P>) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector(`#sheet-option-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div role="listbox" aria-label={label} ref={list}>
      {options.map((option, i) => {
        const isFirstOfGroup = option.group && option.group !== options[i - 1]?.group;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: labels can repeat, and options hold no state
          <div key={i} role="presentation">
            {!isSearching && isFirstOfGroup && (
              <div className="sheet-group" role="presentation">
                {option.group}
              </div>
            )}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keys are handled in the box above it */}
            <div
              className={`sheet-option ${i === at ? "is-on" : ""}`}
              role="option"
              id={`sheet-option-${i}`}
              aria-selected={i === at}
              tabIndex={-1}
              onClick={() => onChoose(option)}
            >
              {option.icon && <Icon name={option.icon} size={15} />}
              <span>{option.label}</span>
              {option.meta && (isSearching || !option.group) && <small>{option.meta}</small>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Under the cell, or above it if there's more room. In the page's body, so the sheet doesn't clip it. */
function CellPop({
  anchor,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const [place] = useState(() => () => {
    const el = pop.current;
    const r = anchor.current?.getBoundingClientRect();
    if (!el || !r) return;
    el.style.minWidth = `${Math.max(r.width, 220)}px`;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const isAbove = below < Math.min(el.scrollHeight, 220) && above > below;
    el.style.maxHeight = `${Math.min(320, Math.max(isAbove ? above : below, 80))}px`;
    const left = Math.min(r.left, window.innerWidth - el.offsetWidth - 8);
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${isAbove ? r.top - el.offsetHeight - 4 : r.bottom + 4}px`;
  });
  useLayoutEffect(place);
  useEffect(() => {
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [place]);
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: only keeps the typing focus in the cell
    <div ref={pop} id="sheet-pop" className="sheet-pop" onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>,
    document.body,
  );
}
