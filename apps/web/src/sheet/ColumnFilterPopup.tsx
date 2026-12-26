import type { ColumnFilter, FilterItem } from "@moneymap/client/lib/filters";
import { parseMoney } from "@moneymap/client/lib/money";
import type { Months } from "@moneymap/client/lib/months";
import { containsAll, words } from "@moneymap/client/lib/words";
import { useMemo, useRef, useState } from "react";
import { Dialog, Popover } from "react-aria-components";
import { Icon } from "../ui/Icon";
import { hasMouse } from "../ui/media";
import { groupsOf, itemsOf } from "./filters";
import { Timeline, type TimeUnit } from "./Timeline";
import type { FilterSpec } from "./types";

// Redrawing hundreds of rows takes a moment, so fast typing waits for a pause.
const SEND_MS = 60;
const LONG_LIST = 8;

let lastUnit: TimeUnit = "months";

interface Props<R> {
  label: string;
  spec: FilterSpec<R>;
  filter: ColumnFilter | undefined;
  preset: ColumnFilter | null;
  rows: readonly R[];
  anchor: Element;
  onChange: (filter: ColumnFilter | null) => void;
  onClose: () => void;
}

interface Draft {
  q: string;
  min: string;
  max: string;
  on: ReadonlySet<string>;
  months: Months | null;
}

function filterOf({ q, min, max, on, months }: Draft, items: FilterItem[]): ColumnFilter | null {
  const filter: ColumnFilter = {};
  if (words(q).length) filter.q = q.trim();
  if (parseMoney(min)) filter.min = min.trim();
  if (parseMoney(max)) filter.max = max.trim();
  if (items.some((x) => !on.has(x.key))) filter.keys = [...on];
  if (months) filter.months = months;
  return Object.keys(filter).length ? filter : null;
}

// With everything unticked no rows show, which is only useful while the popup is open.
function withoutEmptyList(filter: ColumnFilter | null): ColumnFilter | null {
  if (!filter?.keys || filter.keys.length) return filter;
  const { keys: _, ...rest } = filter;
  return Object.keys(rest).length ? rest : null;
}

function focusFirstInput(form: HTMLFormElement | null) {
  // On touch screens, focus would bring up a keyboard over the list.
  if (!hasMouse()) return;
  form?.querySelector<HTMLElement>('input:not([type="radio"])')?.focus({ preventScroll: true });
}

export function ColumnFilterPopup<R>(props: Props<R>) {
  const { label, spec, filter, preset, rows, anchor, onChange, onClose } = props;
  // Kept from when it opened, so the list doesn't change under the pointer.
  const [items] = useState(() => (spec.date ? [] : itemsOf(spec, rows)));
  const [draft, setDraft] = useState<Draft>(() => ({
    q: filter?.q ?? "",
    min: filter?.min ?? "",
    max: filter?.max ?? "",
    on: new Set(filter?.keys ?? items.map((x) => x.key)),
    months: filter?.months ?? null,
  }));
  const [unit, setUnit] = useState(lastUnit);
  const [query, setQuery] = useState("");
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [heading] = useState(() => ({ current: anchor.closest("th") ?? anchor }));
  const [opened] = useState(() => JSON.stringify(filter ?? null));
  const sent = useRef(opened);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dates = useMemo(() => rows.map((row) => spec.date?.(row) ?? ""), [rows, spec]);

  const { q, min, max, on, months } = draft;
  const chosen = filterOf(draft, items);
  const find = (text: string) =>
    items.filter((x) => containsAll(`${x.label} ${x.group ?? ""}`, text));
  const shown = find(query);

  function send(next: ColumnFilter | null) {
    clearTimeout(timer.current);
    const text = JSON.stringify(next);
    if (text === sent.current) return;
    sent.current = text;
    onChange(next);
  }
  function change(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => send(filterOf(next, items)), SEND_MS);
  }
  function close() {
    // One that already had nothing ticked can stay that way.
    send(JSON.stringify(chosen) === opened ? chosen : withoutEmptyList(chosen));
    onClose();
  }

  const toggle = (list: FilterItem[], isOn: boolean) => {
    const next = new Set(on);
    for (const { key } of list) {
      if (isOn) next.add(key);
      else next.delete(key);
    }
    change({ on: next });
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
  const range = (value: string, end: "min" | "max", name: string) => (
    <input
      className="input"
      inputMode="decimal"
      autoComplete="off"
      placeholder={name}
      aria-label={name}
      aria-invalid={value.trim() !== "" && !parseMoney(value)}
      value={value}
      onChange={(e) => change({ [end]: e.target.value })}
    />
  );

  return (
    <Popover
      className={`filter-pop ${spec.date ? "has-timeline" : ""}`}
      triggerRef={heading}
      isOpen
      placement="bottom start"
      offset={4}
      maxHeight={420}
      restoreFocus={() => anchor as HTMLElement}
      onOpenChange={(isOpen) => {
        if (!isOpen) close();
      }}
    >
      <Dialog aria-label={`Filter by ${label}`} className="filter-dialog">
        <form
          ref={focusFirstInput}
          className="filter-form"
          onSubmit={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <button type="submit" hidden>
            Done
          </button>
          <div className="filter-head">
            <strong>{label}</strong>
            {(chosen || preset) && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  send(chosen ? null : preset);
                  onClose();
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
              onChange={(e) => change({ q: e.target.value })}
            />
          )}
          {spec.cents && (
            <div className="filter-range">
              {range(min, "min", "From")}
              <span>to</span>
              {range(max, "max", "To")}
            </div>
          )}
          {items.length > LONG_LIST && (
            <input
              className="input"
              type="search"
              autoComplete="off"
              placeholder="Search"
              aria-label="Search this list"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                change({ on: new Set(find(e.target.value).map((x) => x.key)) });
              }}
            />
          )}
          {items.length > 0 && (
            <fieldset className="filter-list" aria-label="Show">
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
            </fieldset>
          )}
          {spec.date && (
            <Timeline
              dates={dates}
              chosen={months}
              onChoose={(next) => change({ months: next })}
              unit={unit}
              onUnit={(next) => {
                lastUnit = next;
                setUnit(next);
              }}
            />
          )}
        </form>
      </Dialog>
    </Popover>
  );
}

interface CheckOptionProps {
  label: string;
  className?: string;
  list: FilterItem[];
  on: ReadonlySet<string>;
  onToggle: (list: FilterItem[], isOn: boolean) => void;
}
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
