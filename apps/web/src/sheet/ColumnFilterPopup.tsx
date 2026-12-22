/* The filter for one column of a spreadsheet page, like the ones in Excel's column headers. Changes apply right away. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { parseMoney } from "../lib/money";
import { Icon } from "../ui/Icon";
import { hasMouse } from "../ui/useMediaQuery";
import { containsAll, groupsOf, itemsOf, words } from "./filters";
import { Timeline, type TimeUnit } from "./Timeline";
import type { ColumnFilter, FilterItem, FilterSpec } from "./types";

let lastUnit: TimeUnit = "months"; /* what the timeline picks, the same as last time */

interface Props<R> {
  label: string;
  spec: FilterSpec<R>;
  filter: ColumnFilter | undefined;
  /** For dates, what the household starts with, to offer while nothing is filtered. */
  preset: ColumnFilter | null;
  /** Those the other filters let through, for the checklist. For dates, all of them. */
  rows: readonly R[];
  anchor: HTMLElement;
  onChange: (filter: ColumnFilter | null) => void;
  onClose: (returnFocus: boolean) => void;
}

export function ColumnFilterPopup<R>(props: Props<R>) {
  const { label, spec, filter, preset, rows, anchor, onChange, onClose } = props;
  /* As they were when it opened, so the list doesn't change under the pointer. */
  const [items] = useState(() => (spec.date ? [] : itemsOf(spec, rows)));
  const [q, setQ] = useState(filter?.q ?? "");
  const [min, setMin] = useState(filter?.min ?? "");
  const [max, setMax] = useState(filter?.max ?? "");
  const [on, setOn] = useState(() => new Set(filter?.keys ?? items.map((x) => x.key)));
  const [months, setMonths] = useState(filter?.months ?? null);
  const [unit, setUnit] = useState(lastUnit);
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const element = useRef<HTMLDivElement>(null);
  const dates = useMemo(() => rows.map((row) => spec.date?.(row) ?? ""), [rows, spec]);

  const shown = items.filter((x) => containsAll(`${x.label} ${x.group ?? ""}`, query));

  /* Unticking everything shows nothing, so there's something to tick. Closing it like that takes the filter off. */
  const everything = items.every((x) => on.has(x.key));
  const chosen = useMemo((): ColumnFilter | null => {
    const out: ColumnFilter = {};
    if (words(q).length) out.q = q.trim();
    if (parseMoney(min)) out.min = min.trim();
    if (parseMoney(max)) out.max = max.trim();
    if (items.length && !everything) out.keys = [...on];
    if (months) out.months = months;
    return Object.keys(out).length ? out : null;
  }, [q, min, max, on, months, items, everything]);

  const sent = useRef(JSON.stringify(filter ?? null));
  const latest = useRef({ onChange, onClose, chosen });
  useLayoutEffect(() => {
    latest.current = { onChange, onClose, chosen };
  });
  /* Hundreds of rows take a moment to redraw, so while a key is held they wait for a pause. */
  useEffect(() => {
    const text = JSON.stringify(chosen);
    if (text === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text;
      latest.current.onChange(chosen);
    }, 60);
    return () => clearTimeout(timer);
  }, [chosen]);

  const [close] = useState(() => (returnFocus: boolean) => {
    const { chosen: now, onChange: change, onClose: closed } = latest.current;
    const isEmpty = now?.keys && !now.keys.length;
    const { keys: _, ...rest } = now ?? {};
    const final = isEmpty ? (Object.keys(rest).length ? rest : null) : now;
    if (JSON.stringify(final) !== sent.current) {
      sent.current = JSON.stringify(final);
      change(final);
    }
    closed(returnFocus);
  });

  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!element.current?.contains(target) && !anchor.contains(target)) close(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [anchor, close]);

  useLayoutEffect(() => {
    const el = element.current;
    if (!el) return;
    const r = (anchor.closest("th") ?? anchor).getBoundingClientRect();
    const top = Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 260));
    el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${top}px`;
    el.style.maxHeight = `${Math.min(420, window.innerHeight - top - 12)}px`;
    /* On touch screens, typing focus would bring up the keyboard over the list. */
    const first = hasMouse() && el.querySelector<HTMLElement>('input:not([type="radio"])');
    (first || el).focus({ preventScroll: true });
  }, [anchor]);

  const toggle = (list: FilterItem[], isOn: boolean) => {
    const next = new Set(on);
    for (const { key } of list) {
      if (isOn) next.add(key);
      else next.delete(key);
    }
    setOn(next);
  };
  const option = (x: FilterItem, className = "") => (
    <CheckOption
      key={x.key}
      label={x.label}
      className={className}
      list={[x]}
      on={on}
      onToggle={toggle}
    />
  );
  const range = (value: string, set: (text: string) => void, name: string) => (
    <input
      className="input"
      inputMode="decimal"
      autoComplete="off"
      placeholder={name}
      aria-label={name}
      aria-invalid={value.trim() !== "" && !parseMoney(value)}
      value={value}
      onChange={(e) => set(e.target.value)}
    />
  );

  return createPortal(
    <div
      ref={element}
      className={`filter-pop ${spec.date ? "has-timeline" : ""}`}
      role="dialog"
      aria-label={`Filter by ${label}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        const isDone =
          e.key === "Escape" || (e.key === "Enter" && e.target instanceof HTMLInputElement);
        if (!isDone) return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }}
      onBlur={({ relatedTarget, currentTarget }) => {
        if (!relatedTarget || currentTarget.contains(relatedTarget)) return;
        if (!anchor.contains(relatedTarget)) close(false);
      }}
    >
      <div className="filter-head">
        <strong>{label}</strong>
        {(chosen || preset) && (
          <button
            type="button"
            className="link"
            onClick={() => {
              const next = chosen ? null : preset;
              sent.current = JSON.stringify(next);
              onChange(next);
              onClose(true);
            }}
          >
            {chosen ? "Clear" : "Use household’s dates"}
          </button>
        )}
      </div>
      {spec.text && (
        <input
          className="input"
          autoComplete="off"
          placeholder="Contains…"
          aria-label="Contains"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      )}
      {spec.cents && (
        <div className="filter-range">
          {range(min, setMin, "From")}
          <span>to</span>
          {range(max, setMax, "To")}
        </div>
      )}
      {items.length > 8 && (
        <input
          className="input"
          type="search"
          autoComplete="off"
          placeholder="Search"
          aria-label="Search this list"
          value={query}
          onChange={(e) => {
            /* As in Excel, searching the list selects what it finds. */
            const text = e.target.value;
            setQuery(text);
            const found = items.filter((x) => containsAll(`${x.label} ${x.group ?? ""}`, text));
            setOn(new Set(found.map((x) => x.key)));
          }}
        />
      )}
      {items.length > 0 && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset can't scroll like this
        <div className="filter-list" role="group" aria-label="Show">
          {shown.length ? (
            <>
              <CheckOption label="Select all" list={shown} on={on} onToggle={toggle} />
              <hr className="menu-divider" />
              {groupsOf(shown).map(([group, children]) => {
                if (!group) return children.map((x) => option(x));
                const isOpen = query !== "" || !folded.has(group);
                return (
                  <div key={group}>
                    <div className="filter-group">
                      <CheckOption label={group} list={children} on={on} onToggle={toggle} />
                      <button
                        type="button"
                        className="filter-fold"
                        aria-expanded={isOpen}
                        aria-label={`${group}, show or hide the list`}
                        onClick={() => {
                          const next = new Set(folded);
                          if (!next.delete(group)) next.add(group);
                          setFolded(next);
                        }}
                      >
                        <Icon name="chevronRight" size={14} />
                      </button>
                    </div>
                    {isOpen && children.map((x) => option(x, "is-child"))}
                  </div>
                );
              })}
            </>
          ) : (
            <p className="filter-none">No match</p>
          )}
        </div>
      )}
      {spec.date && (
        <Timeline
          dates={dates}
          chosen={months}
          onChoose={setMonths}
          unit={unit}
          onUnit={(next) => {
            lastUnit = next;
            setUnit(next);
          }}
        />
      )}
    </div>,
    document.body,
  );
}

interface CheckOptionProps {
  label: string;
  className?: string;
  list: FilterItem[];
  on: ReadonlySet<string>;
  onToggle: (list: FilterItem[], isOn: boolean) => void;
}
/** Ticked if everything in its list is, and half-ticked if only some of it is. */
function CheckOption({ label, className = "", list, on, onToggle }: CheckOptionProps) {
  const count = list.filter((x) => on.has(x.key)).length;
  const isAll = count > 0 && count === list.length;
  return (
    <label className={`filter-option ${className}`}>
      <input
        type="checkbox"
        checked={isAll}
        ref={(box) => {
          if (box) box.indeterminate = count > 0 && !isAll;
        }}
        onChange={(e) => onToggle(list, e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
