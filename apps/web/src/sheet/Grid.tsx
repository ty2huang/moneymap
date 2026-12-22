/*
 * A small spreadsheet: select cells, type over them, copy, paste and fill down. It doesn't know what the rows mean. The page
 * describes columns that turn a row into text, and text into a change (types.ts).
 *
 * Only the rows in sight are in the page. The selection follows its rows when others are added, moved or deleted around them,
 * such as by someone else.
 */
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Icon } from "../ui/Icon";
import { Tip } from "../ui/Tip";
import { toast } from "../ui/toast";
import { CellEditor, type EditorHandle } from "./CellEditor";
import { parseCells } from "./clipboard";
import type { Change, Column, Selection, SheetRow, Sort } from "./types";

/* The styles use these too. */
const EDGE = 36; /* width of the row numbers, and of the row menus */
const ROW = 34;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));

interface Spot {
  r: number;
  c: number;
  /** The row's, to find it again. */
  id: string | undefined;
}
interface Selected {
  /** The active cell. */
  cur: Spot;
  /** The opposite corner. */
  end: Spot;
  /** Entire rows are selected. */
  isWhole: boolean;
}
interface Editing {
  id: string;
  c: number;
  typed: string | undefined;
}

export interface GridHandle {
  focus: () => void;
  /** Selects a cell and scrolls to it. */
  goTo: (id: string, key: string) => void;
  /** Selects the first or last row and scrolls to it. */
  jump: (toEnd: boolean) => void;
}

interface Props<R, P> {
  ref?: Ref<GridHandle>;
  label: string;
  columns: Column<R, P>[];
  rows: R[];
  isReadOnly: boolean;
  sort: Sort;
  isFiltered: (key: string) => boolean;
  /** The column whose filter is open. */
  openFilter: string | null;
  onSort: (key: string) => void;
  onFilter: (key: string, anchor: HTMLElement) => void;
  /** Saves the changes, and returns why any of them can't be. */
  onEdit: (changes: Change<R, P>[]) => string[];
  /** Returns true to handle opening a cell itself. typed is the key pressed, if any. */
  onOpen?: ((row: R, key: string, typed: string | undefined) => boolean) | undefined;
  onDeleteRows: (rows: R[]) => void;
  onMenu: (rows: R[], anchor: Element, at?: { x: number; y: number }) => void;
  onSelect: (selection: Selection<R, P>) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const nowhere: Spot = { r: 0, c: 0, id: undefined };
const rangeOf = ({ cur, end }: Selected) => ({
  r1: Math.min(cur.r, end.r),
  r2: Math.max(cur.r, end.r),
  c1: Math.min(cur.c, end.c),
  c2: Math.max(cur.c, end.c),
});

export function Grid<R extends SheetRow, P extends object>(props: Props<R, P>) {
  const { label, columns, rows, isReadOnly, sort, onSelect } = props;
  const [stored, setStored] = useState<Selected>({ cur: nowhere, end: nowhere, isWhole: false });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [isFilling, setIsFilling] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const editor = useRef<EditorHandle>(null);
  const isLeaving = useRef(false); /* Escape, then Tab, moves focus out of the grid */
  const last = columns.length - 1;
  const hasMenus = !isReadOnly;

  /* Where the selection is now that the rows may have changed. */
  const selected = useMemo((): Selected => {
    const find = (spot: Spot): Spot => {
      if (spot.id !== undefined && rows[spot.r]?.id === spot.id) return spot;
      const found = spot.id === undefined ? -1 : rows.findIndex((row) => row.id === spot.id);
      const r = found >= 0 ? found : clamp(spot.r, 0, Math.max(0, rows.length - 1));
      return { r, c: spot.c, id: rows[r]?.id };
    };
    return { ...stored, cur: find(stored.cur), end: find(stored.end) };
  }, [stored, rows]);

  /* Event handlers run several steps in a row, so they read the latest state here rather than from the render they're from. */
  const now = useRef({ props, selected, editing });
  useLayoutEffect(() => {
    now.current = { props, selected, editing };
  });
  const select = (next: Selected) => {
    now.current.selected = next;
    setStored(next);
  };
  const setEdit = (next: Editing | null) => {
    now.current.editing = next;
    setEditing(next);
  };

  const editingRow = editing ? rows.findIndex((row) => row.id === editing.id) : -1;
  const kept = [selected.cur.r, editingRow];
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW,
    getItemKey: (i) => rows[i]?.id ?? i,
    overscan: 12,
    scrollMargin: 0,
    useFlushSync: false,
    /* The active cell stays in the page even out of sight, for what's being typed and for screen readers. */
    rangeExtractor: (range) => {
      const shown = defaultRangeExtractor(range);
      const extra = kept.filter((i) => i >= 0 && i < rows.length && !shown.includes(i));
      return extra.length ? [...new Set([...shown, ...extra])].sort((a, b) => a - b) : shown;
    },
  });

  /* ---------- Moving around ---------- */

  const focus = () => table.current?.focus({ preventScroll: true });

  /** Scrolls just enough to show a cell that the sticky header or first columns would cover. */
  function reveal(r: number, c: number) {
    const box = scroller.current;
    const heading = table.current?.tHead?.rows[0]?.cells[c + 1];
    if (!box || !heading) return;
    const headHeight = heading.offsetHeight;
    const top = r * ROW;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + ROW + headHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = top + ROW + headHeight - box.clientHeight;
    }
    if (c === 0) return; /* always in view */
    const dates = table.current?.tHead?.rows[0]?.cells[1]?.offsetWidth ?? 0;
    const view = box.getBoundingClientRect();
    const cell = heading.getBoundingClientRect();
    const left = view.left + EDGE + dates;
    const right = view.left + box.clientWidth - (hasMenus ? EDGE : 0);
    if (cell.left < left) box.scrollLeft -= left - cell.left;
    else if (cell.right > right) box.scrollLeft += cell.right - right;
  }

  const spot = (r: number, c: number): Spot => {
    const all = now.current.props.rows;
    const row = clamp(r, 0, Math.max(0, all.length - 1));
    return { r: row, c: clamp(c, 0, last), id: all[row]?.id };
  };
  function go(r: number, c: number, { isExtending = false, isWhole = false } = {}) {
    const end = spot(r, isWhole ? last : c);
    const cur = isExtending ? now.current.selected.cur : spot(r, c);
    select({ cur: isWhole ? { ...cur, c: 0 } : cur, end, isWhole });
    reveal(end.r, isWhole ? 0 : end.c);
  }

  /** Moves to the next or previous cell, wrapping to the next row. False at either end of the grid. */
  function tab(isBack: boolean): boolean {
    const { cur } = now.current.selected;
    const n = columns.length;
    const at = cur.r * n + cur.c + (isBack ? -1 : 1);
    if (at < 0 || at >= now.current.props.rows.length * n) return false;
    go(Math.floor(at / n), at % n);
    return true;
  }

  useImperativeHandle(props.ref, () => ({
    focus,
    goTo(id, key) {
      const r = now.current.props.rows.findIndex((row) => row.id === id);
      if (r < 0) return;
      const c = columns.findIndex((col) => col.key === key);
      go(r, Math.max(0, c));
      focus();
    },
    jump(toEnd) {
      const box = scroller.current;
      if (!box) return;
      const count = now.current.props.rows.length;
      if (count) go(toEnd ? count - 1 : 0, 0);
      box.scrollTop = toEnd ? count * ROW + ROW : 0;
    },
  }));

  /* Rows added or deleted above by someone else don't move what's in sight. */
  const top = useRef<{ id: string; r: number } | null>(null);
  const noteTop = () => {
    const r = Math.floor((scroller.current?.scrollTop ?? 0) / ROW);
    const id = rows[r]?.id;
    top.current = id === undefined ? null : { id, r };
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the rows change
  useLayoutEffect(() => {
    const was = top.current;
    if (was && rows[was.r]?.id !== was.id && scroller.current) {
      const r = rows.findIndex((row) => row.id === was.id);
      if (r >= 0) scroller.current.scrollTop += (r - was.r) * ROW;
    }
    noteTop();
  }, [rows]);

  /* ---------- What's selected ---------- */

  const g = rangeOf(selected);
  const selectedRows = () => {
    const { r1, r2 } = rangeOf(now.current.selected);
    return now.current.props.rows.slice(r1, r2 + 1).filter((row) => !row.isNew);
  };
  useEffect(() => {
    const { r1, r2, c1, c2 } = rangeOf(selected);
    onSelect({
      rows: rows.slice(r1, r2 + 1).filter((row) => !row.isNew),
      columns: columns.slice(c1, c2 + 1),
      isWhole: selected.isWhole,
      cells: rows.length ? (r2 - r1 + 1) * (c2 - c1 + 1) : 0,
    });
  }, [selected, rows, columns, onSelect]);

  /* ---------- Editing one cell ---------- */

  /** Saves, and redraws right away, so what follows sees the new rows. */
  const save = (changes: Change<R, P>[]): string[] =>
    flushSync(() => now.current.props.onEdit(changes));

  function startEdit(typed?: string) {
    const { selected: at, editing: open, props: p } = now.current;
    const row = p.rows[at.cur.r];
    const column = columns[at.cur.c];
    if (!row || !column || open) return;
    if (p.onOpen?.(row, column.key, typed) || isReadOnly) return;
    select({ cur: at.cur, end: at.cur, isWhole: false });
    reveal(at.cur.r, at.cur.c);
    setEdit({ id: row.id, c: at.cur.c, typed });
  }

  /** Saves what the editor made of the text. Returns why it can't, if so. */
  function saveEdit(row: R, patch: P | null): string | undefined {
    const { cur } = now.current.selected;
    const [error] = patch && Object.keys(patch).length ? save([{ row, patch }]) : [];
    if (error) return error;
    setEdit(null); /* first, because removing the box blurs it */
    if (row.isNew && patch) {
      /* The new row takes the blank one's place, and the selection stays on it. */
      const at = spot(cur.r, cur.c);
      select({ cur: at, end: at, isWhole: false });
      reveal(now.current.props.rows.length - 1, cur.c); /* keeps the blank line in view */
    }
    return undefined;
  }

  /** Saves when the person clicks elsewhere. Text that can't be used is dropped, with a message. */
  function settle() {
    if (!now.current.editing) return;
    const isSaved = editor.current?.commit((error) => toast(`Not saved: ${error}`, "error"));
    if (!isSaved) setEdit(null);
  }

  /* Someone else may delete the row while it's being edited. */
  const isEditedRowGone = editing !== null && editingRow < 0;
  useEffect(() => {
    if (!isEditedRowGone) return;
    setEditing(null);
    toast("Someone deleted the row you were editing.", "info");
    table.current?.focus({ preventScroll: true });
  }, [isEditedRowGone]);

  /* ---------- Editing many cells ---------- */

  /** Writes a block of text. targets: rows, where null starts a new one. Returns why any cells were skipped. */
  function write(targets: (R | null)[], texts: string[][], c1: number): string[] {
    const width = texts[0]?.length ?? 0;
    const signed = Array.from({ length: width }, (_, j) =>
      texts.some((line) => /^\s*[-+−(]/.test(line[j] ?? "")),
    );
    const blank = now.current.props.rows.find((row) => row.isNew);
    const covered = columns.slice(c1, c1 + width);
    const problems: string[] = [];
    const changes: Change<R, P>[] = [];
    targets.forEach((target, i) => {
      const row = target ?? blank;
      if (!row) return;
      const textAt = (j: number) => (texts[i]?.[j] ?? "").trim();
      const given = covered.filter((_, j) => textAt(j)).map((col) => col.key);
      let draft: R = row;
      let patch = {} as P;
      covered.forEach((column, j) => {
        const text = textAt(j);
        if (!text && !target) return;
        let change: P | null = null;
        let problem: string | undefined;
        if (text) {
          const result = column.parse(text, draft, { signed: signed[j] ?? false, given });
          if ("patch" in result) change = result.patch;
          else problem = result.error;
        } else {
          change = column.clear(draft);
          problem = column.required;
        }
        if (change) {
          draft = { ...draft, ...change };
          patch = { ...patch, ...change };
        } else if (problem) problems.push(problem);
      });
      if (Object.keys(patch).length) changes.push({ row, patch });
    });
    return changes.length ? [...problems, ...save(changes)] : problems;
  }

  function report(problems: string[]) {
    const [first] = problems;
    if (!first) return;
    const skipped = problems.length === 1 ? "Skipped a cell" : `Skipped ${problems.length} cells`;
    toast(`${skipped}. ${first}`, "error");
  }

  function copyText(): string {
    const { r1, r2, c1, c2 } = rangeOf(now.current.selected);
    return now.current.props.rows
      .slice(r1, r2 + 1)
      .filter((row) => !row.isNew || r1 === r2)
      .map((row) =>
        columns
          .slice(c1, c2 + 1)
          .map((col) => col.text(row))
          .join("\t"),
      )
      .join("\n");
  }

  /** A smaller block repeats to fill the selection. Rows that run past the blank line or the end are added as new. */
  function pasteText(text: string) {
    const block = parseCells(text);
    const { r1, r2, c1, c2 } = rangeOf(now.current.selected);
    const all = now.current.props.rows;
    const height = block.length;
    const width = Math.max(...block.map((line) => line.length));
    const tile = (size: number, chosen: number) => (chosen % size === 0 ? chosen : size);
    const h = all[r1]?.isNew ? height : tile(height, r2 - r1 + 1);
    const w = tile(width, c2 - c1 + 1);
    const targets = Array.from({ length: h }, (_, i) => {
      const row = all[r1 + i];
      return row && !row.isNew ? row : null;
    });
    const texts = targets.map((_, i) =>
      Array.from({ length: w }, (__, j) => block[i % height]?.[j % width] ?? ""),
    );
    report(write(targets, texts, c1));
    const end = spot(r1 + h - 1, c1 + w - 1);
    select({ cur: spot(r1, c1), end, isWhole: false });
    const isLonger = targets.includes(null);
    reveal(isLonger ? now.current.props.rows.length - 1 : end.r, end.c);
  }

  /** Copies the rows r1 to r2 of the selected columns down to row `to`, repeating them as needed. */
  function fill(r1: number, r2: number, to: number) {
    const { c1, c2 } = rangeOf(now.current.selected);
    const all = now.current.props.rows;
    const covered = columns.slice(c1, c2 + 1);
    const targets: R[] = [];
    const texts: string[][] = [];
    for (let r = r2 + 1; r <= to; r++) {
      const target = all[r];
      const source = all[r1 + ((r - r2 - 1) % (r2 - r1 + 1))];
      if (!target || target.isNew || !source) continue;
      targets.push(target);
      texts.push(covered.map((col) => (col.editText ?? col.text)(source)));
    }
    if (targets.length) report(write(targets, texts, c1));
  }

  function clearCells() {
    const targets = selectedRows();
    if (!targets.length) return;
    if (now.current.selected.isWhole) {
      now.current.props.onDeleteRows(targets);
      return;
    }
    const { c1, c2 } = rangeOf(now.current.selected);
    const empty = Array<string>(c2 - c1 + 1).fill("");
    const problems = write(
      targets,
      targets.map(() => empty),
      c1,
    );
    report([...new Set(problems)]);
  }

  /* Clipboard events don't reliably reach a focused table, so the page listens for them. */
  const clipboard = useRef((_: ClipboardEvent) => {});
  useLayoutEffect(() => {
    clipboard.current = (e) => {
      if (document.activeElement !== table.current || !e.clipboardData) return;
      e.preventDefault();
      if (e.type === "paste") {
        if (!isReadOnly) pasteText(e.clipboardData.getData("text/plain"));
        return;
      }
      e.clipboardData.setData("text/plain", copyText());
      if (e.type === "cut" && !isReadOnly && !now.current.selected.isWhole) clearCells();
    };
  });
  useEffect(() => {
    const types = ["copy", "cut", "paste"] as const;
    const listen = (e: ClipboardEvent) => clipboard.current(e);
    for (const type of types) document.addEventListener(type, listen);
    return () => {
      for (const type of types) document.removeEventListener(type, listen);
    };
  }, []);

  /* ---------- Keyboard ---------- */

  function onKeyDown(e: KeyboardEvent) {
    if (editing || e.target !== table.current || !rows.length) return;
    const { key } = e;
    const isMod = e.ctrlKey || e.metaKey;
    const isExtending = e.shiftKey;
    const { cur, end, isWhole } = now.current.selected;
    const from = isExtending ? end : cur;
    const wasLeaving = isLeaving.current;
    isLeaving.current = key === "Escape" || (wasLeaving && (key === "Tab" || key === "Shift"));

    const step = isMod ? 1e6 : 1;
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [-step, 0],
      ArrowDown: [step, 0],
      ArrowLeft: [0, -step],
      ArrowRight: [0, step],
    };
    const arrow = arrows[key];
    if (arrow) {
      go(from.r + arrow[0], from.c + arrow[1], {
        isExtending,
        isWhole: isWhole && isExtending,
      });
    } else if (key === "Home" || key === "End") {
      const isHome = key === "Home";
      const r = isMod ? (isHome ? 0 : rows.length - 1) : from.r;
      go(r, isHome ? 0 : last, { isExtending });
    } else if (key === "PageUp" || key === "PageDown") {
      const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / ROW) - 2);
      go(from.r + (key === "PageUp" ? -page : page), from.c, { isExtending });
    } else if (key === "Tab") {
      if (isReadOnly || wasLeaving || !tab(e.shiftKey)) return;
    } else if (key === "Enter" || key === "F2") startEdit();
    else if (key === " " && isExtending) go(cur.r, 0, { isWhole: true });
    else if (isMod && !e.altKey && key.toLowerCase() === "a") {
      select({ cur: spot(0, 0), end: spot(rows.length - 1, last), isWhole: false });
    } else if (isReadOnly) return;
    else if (isMod && !e.altKey) {
      const k = key.toLowerCase();
      if (k === "z" && !isExtending) props.onUndo();
      else if (k === "y" || k === "z") props.onRedo();
      else return;
    } else if (key === "Delete" || key === "Backspace") clearCells();
    else if (key.length === 1 && !e.altKey) startEdit(key);
    else return;
    e.preventDefault();
  }

  /* ---------- Mouse and touch ---------- */

  function locate(target: Element | null): { r: number; c: number } | null {
    const cell = target?.closest<HTMLTableCellElement>("td, th");
    const row = cell?.closest<HTMLTableRowElement>("tr[data-index]");
    if (!cell || !row || !table.current?.contains(row)) return null;
    return { r: Number(row.dataset.index), c: cell.cellIndex - 1 };
  }

  function onPointerDown(e: ReactPointerEvent) {
    const target = e.target as Element;
    if (e.button !== 0 || e.pointerType === "touch") return;
    let at = locate(target);
    if (!at) return;
    const isFill = target.classList.contains("fill-handle");
    const isWhole = at.c < 0;
    const onButton = target.closest("button");
    if (!onButton)
      e.preventDefault(); /* no text selection, and focus stays until the edit is saved */
    if (now.current.editing) {
      const id = rows[at.r]?.id;
      settle();
      at = { ...at, r: now.current.props.rows.findIndex((row) => row.id === id) };
    }
    if (onButton) {
      if (at.c <= last) go(at.r, at.c); /* the row menu selects its own row */
      return;
    }
    focus();
    const base = rangeOf(now.current.selected);
    if (isFill) setIsFilling(true);
    else go(at.r, clamp(at.c, 0, last), { isExtending: e.shiftKey, isWhole });

    const drag = new AbortController();
    const { signal } = drag;
    const onMove = (event: PointerEvent) => {
      const box = scroller.current;
      if (!box) return;
      const view = box.getBoundingClientRect();
      if (event.clientY > view.bottom - 24) box.scrollTop += 18;
      else if (event.clientY < view.top + ROW + 12) box.scrollTop -= 18;
      const over = locate(
        document.elementFromPoint(
          clamp(event.clientX, view.left + 1, view.right - 20),
          clamp(event.clientY, view.top + ROW + 1, view.bottom - 18),
        ),
      );
      if (!over) return;
      const { end } = now.current.selected;
      if (isFill) {
        select({
          cur: spot(base.r1, base.c1),
          end: spot(Math.max(base.r2, over.r), base.c2),
          isWhole: false,
        });
      } else if (over.r !== end.r || over.c !== end.c) {
        go(over.r, clamp(over.c, 0, last), { isExtending: true, isWhole });
      }
    };
    const onStop = () => {
      drag.abort();
      setIsFilling(false);
      const { end } = now.current.selected;
      if (isFill && end.r > base.r2) fill(base.r1, base.r2, end.r);
    };
    document.addEventListener("pointermove", onMove, { signal });
    document.addEventListener("pointerup", onStop, { signal });
    document.addEventListener("pointercancel", onStop, { signal });
  }

  function onDoubleClick(e: MouseEvent) {
    const at = locate(e.target as Element);
    const isCell = at && at.c >= 0 && at.c <= last;
    if (isCell && !editing && !(e.target as Element).closest("button")) startEdit();
  }

  function onClick(e: MouseEvent) {
    const target = e.target as Element;
    const at = locate(target);
    if (!at) return;
    const menu = target.closest("[data-row-menu]");
    const row = rows[at.r];
    if (menu && row) {
      go(at.r, 0, { isWhole: true });
      props.onMenu([row], menu);
      return;
    }
    /* Touch: the first tap selects a cell, the second edits it. */
    const isTouch = (e.nativeEvent as globalThis.PointerEvent).pointerType === "touch";
    if (!isTouch || at.c > last || target.closest("button, .cell-editor")) return;
    const { cur } = selected;
    const isAgain = at.r === cur.r && at.c === cur.c;
    settle();
    focus();
    if (isAgain) startEdit();
    else go(at.r, Math.max(at.c, 0), { isWhole: at.c < 0 });
  }

  function onContextMenu(e: MouseEvent) {
    if (editing || !hasMenus) return;
    let at = locate(e.target as Element);
    let point = { x: e.clientX, y: e.clientY };
    if (e.target === table.current) {
      /* Opened with the keyboard. */
      at = { ...selected.cur };
      const cell = document.getElementById(cellId(rows[at.r], columns[at.c]));
      const r = cell?.getBoundingClientRect();
      if (r) point = { x: r.left, y: r.bottom };
    }
    if (!at || !rows[at.r] || rows[at.r]?.isNew) return;
    e.preventDefault();
    if (at.r < g.r1 || at.r > g.r2) go(at.r, clamp(at.c, 0, last), { isWhole: at.c < 0 });
    focus();
    if (table.current) props.onMenu(selectedRows(), table.current, point);
  }

  /* ---------- Drawing ---------- */

  const flexible = columns.find((col) => col.isFlexible);
  const minWidth = EDGE + columns.reduce((sum, col) => sum + col.width, 0) + (hasMenus ? EDGE : 0);
  const isMany = g.r1 !== g.r2 || g.c1 !== g.c2;
  const active = rows[selected.cur.r];
  const hasHandle = !isReadOnly && !editing && !selected.isWhole && !rows[g.r2]?.isNew;
  const span = columns.length + (hasMenus ? 2 : 1);

  const editingColumn = editing ? columns[editing.c] : undefined;
  const items = virtualizer.getVirtualItems();
  let drawnTo = 0;
  const body = items.map((item) => {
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
          hasMenu={hasMenus}
          from={isIn ? g.c1 : -1}
          to={isIn ? g.c2 : -1}
          isMany={isMany}
          activeColumn={r === selected.cur.r ? selected.cur.c : -1}
          handleColumn={hasHandle && r === g.r2 && (r > g.r1 || !isFilling) ? g.c2 : -1}
          editor={
            editing && editingColumn && editing.id === row.id ? (
              <CellEditor
                key={`${editing.id} ${editing.c}`}
                ref={editor}
                row={row}
                column={editingColumn}
                typed={editing.typed}
                onSave={(patch) => saveEdit(row, patch)}
                onCancel={() => {
                  setEdit(null);
                  focus();
                }}
                onLeave={(move) => {
                  focus();
                  const { cur } = now.current.selected;
                  if (move === "next" || move === "previous") tab(move === "previous");
                  else if (move !== "stay") go(cur.r + (move === "up" ? -1 : 1), cur.c);
                }}
                onBlur={settle}
              />
            ) : null
          }
        />
      </Fragment>
    );
  });

  return (
    <div className="sheet-scroll" ref={scroller} onScroll={noteTop}>
      <table
        ref={table}
        className="sheet"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a grid is a table with cells to select
        role="grid"
        tabIndex={0}
        aria-label={label}
        aria-multiselectable="true"
        aria-readonly={isReadOnly}
        aria-rowcount={rows.length + 1}
        aria-activedescendant={active ? cellId(active, columns[selected.cur.c]) : undefined}
        style={{ minWidth }}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
        onClick={onClick}
        onContextMenu={onContextMenu}
      >
        <colgroup>
          <col style={{ width: EDGE }} />
          {columns.map((col) => (
            <col key={col.key} style={col === flexible ? undefined : { width: col.width }} />
          ))}
          {hasMenus && <col style={{ width: EDGE }} />}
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
                dir={sort.key === col.key ? sort.dir : null}
                isFiltered={props.isFiltered(col.key)}
                isFilterOpen={props.openFilter === col.key}
                onSort={() => props.onSort(col.key)}
                onFilter={(anchor) => {
                  settle();
                  props.onFilter(col.key, anchor);
                }}
              />
            ))}
            {hasMenus && (
              <th className="sheet-end">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {body}
          {drawnTo < rows.length * ROW && <Gap height={rows.length * ROW - drawnTo} span={span} />}
        </tbody>
      </table>
    </div>
  );
}

const cellId = (row: SheetRow | undefined, column: { key: string } | undefined) =>
  `cell-${row?.id}-${column?.key}`;

/** Stands in for the rows that are out of sight. */
function Gap({ height, span }: { height: number; span: number }) {
  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: it can't get focus
    <tr className="sheet-gap" aria-hidden="true">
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
  hasMenu: boolean;
  /** The selected columns, or -1. */
  from: number;
  to: number;
  isMany: boolean;
  activeColumn: number;
  handleColumn: number;
  editor: ReactNode;
}
const Row = memo(function Row(props: RowProps) {
  const { row, index, columns, hasMenu, from, to, isMany, activeColumn, handleColumn, editor } =
    props;
  const n = index + 1;
  return (
    <tr className={row.isNew ? "is-new" : ""} data-index={index} aria-rowindex={n + 1}>
      <th scope="row" className={`sheet-num ${from >= 0 ? "is-active" : ""}`}>
        <span aria-hidden="true">{row.isNew ? <Icon name="plus" size={14} /> : n}</span>
        <span className="sr-only">{row.isNew ? "New row" : `Row ${n}`}</span>
      </th>
      {columns.map((col, c) => {
        const isIn = c >= from && c <= to;
        const classes = [
          col.isNumeric && "num",
          isIn && isMany && "in-range",
          c === activeColumn && "is-active",
        ];
        return (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a cell in a grid can be selected
          <td
            key={col.key}
            id={cellId(row, col)}
            className={classes.filter(Boolean).join(" ")}
            aria-selected={isIn}
          >
            <div className="cell">{col.render(row)}</div>
            {c === activeColumn && editor}
            {c === handleColumn && <span className="fill-handle" />}
          </td>
        );
      })}
      {hasMenu && (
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
      )}
    </tr>
  );
});
