import type {
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { type CalendarStep, calendarKey } from "../ui/calendarState";
import { hasMouse } from "../ui/media";
import { toast } from "../ui/toast";
import { type Block, blockText, clearedBlock, filledBlock, pastedBlock, readBlock } from "./blocks";
import {
  type Draft,
  draftDate,
  listedOptions,
  moveOption,
  openDraft,
  readDraft,
  toggleCalendar,
  typeText,
} from "./draft";
import { skippedText } from "./messages";
import type { SheetModel, SheetScreen } from "./SheetModel";
import { clamp, rangeOf, rowsIn, type Spot, spotAt } from "./selection";
import type { Column, Option, SheetRow } from "./types";

// sheet.css has these sizes too.
export const EDGE_WIDTH = 36;
export const ROW_HEIGHT = 34;
const DRAG_SCROLL = 18;
const FAR = 1e6;
const SEARCH_AFTER_MS = 250;

type Move = "stay" | "next" | "previous" | "up" | "down";

export const cellId = (row: SheetRow | undefined, column: { key: string } | undefined) =>
  `cell-${row?.id}-${column?.key}`;

export class GridController<R extends SheetRow, P extends object> implements SheetScreen {
  readonly #model: SheetModel<R, P>;
  #box: HTMLDivElement | null = null;
  #table: HTMLTableElement | null = null;
  #searching: ReturnType<typeof setTimeout> | undefined;
  // Tab moves between cells, so Escape and then Tab is how keyboard users leave the grid.
  #isLeaving = false;

  constructor(model: SheetModel<R, P>) {
    this.#model = model;
  }

  readonly attach = (box: HTMLDivElement) => {
    this.#box = box;
    this.#table = box.querySelector("table");
    const page = new AbortController();
    for (const type of ["copy", "cut", "paste"] as const) {
      // On the page, because clipboard events don't reliably reach a focused table.
      document.addEventListener(type, this.#onClipboard, { signal: page.signal });
    }
    const hide = this.#model.show(this);
    return () => {
      page.abort();
      this.#dragging?.abort();
      hide();
      this.#box = null;
      this.#table = null;
    };
  };

  get box() {
    return this.#box;
  }
  get #state() {
    return this.#model.state;
  }
  get #columns() {
    return this.#state.data.columns;
  }
  get #lastColumn() {
    return this.#columns.length - 1;
  }
  get #isReadOnly() {
    return !this.#state.data.canEdit;
  }

  redraw(apply: () => void) {
    const box = this.#box;
    const r = Math.floor((box?.scrollTop ?? 0) / ROW_HEIGHT);
    const id = this.#state.rows[r]?.id;
    flushSync(apply);
    const { rows } = this.#state;
    if (!box?.isConnected || id === undefined || rows[r]?.id === id) return;
    const now = rows.findIndex((row) => row.id === id);
    if (now >= 0) box.scrollTop += (now - r) * ROW_HEIGHT;
  }

  focus() {
    this.#table?.focus({ preventScroll: true });
  }

  goTo(id: string) {
    const r = this.#state.rows.findIndex((row) => row.id === id);
    if (r < 0) return;
    this.#go(r, 0);
    this.focus();
  }

  jump(toEnd: boolean) {
    const count = this.#state.rows.length;
    if (count) this.#go(toEnd ? count - 1 : 0, 0);
    if (this.#box) this.#box.scrollTop = toEnd ? (count + 1) * ROW_HEIGHT : 0;
  }

  #reveal(r: number, c: number) {
    const box = this.#box;
    const headings = this.#table?.tHead?.rows[0]?.cells;
    const heading = headings?.[c + 1];
    if (!box || !heading) return;
    const top = r * ROW_HEIGHT;
    const bottom = top + ROW_HEIGHT + heading.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
    if (c === 0) return;
    const view = box.getBoundingClientRect();
    const cell = heading.getBoundingClientRect();
    const left = view.left + EDGE_WIDTH + (headings?.[1]?.offsetWidth ?? 0);
    const right = view.left + box.clientWidth - EDGE_WIDTH;
    if (cell.left < left) box.scrollLeft -= left - cell.left;
    else if (cell.right > right) box.scrollLeft += cell.right - right;
  }

  #spot(r: number, c: number): Spot {
    return spotAt(this.#state.rows, r, clamp(c, 0, this.#lastColumn));
  }

  #select(cur: Spot, end = cur, isWhole = false) {
    this.#model.set({ selected: { cur, end, isWhole } });
  }

  #go(r: number, c: number, { isExtending = false, isWhole = false } = {}) {
    const end = this.#spot(r, isWhole ? this.#lastColumn : c);
    const cur = isExtending ? this.#state.selected.cur : this.#spot(r, c);
    this.#select(isWhole ? { ...cur, c: 0 } : cur, end, isWhole);
    this.#reveal(end.r, isWhole ? 0 : end.c);
  }

  #tab(isBack: boolean): boolean {
    const { cur } = this.#state.selected;
    const n = this.#columns.length;
    const at = cur.r * n + cur.c + (isBack ? -1 : 1);
    if (at < 0 || at >= this.#state.rows.length * n) return false;
    this.#go(Math.floor(at / n), at % n);
    return true;
  }

  #startEdit(typed?: string) {
    const { rows, editing, selected } = this.#state;
    const { cur } = selected;
    const row = rows[cur.r];
    const column = this.#columns[cur.c];
    if (!row || !column || editing) return;
    if (this.#model.source.open(row, column.key, typed) || this.#isReadOnly) return;
    this.#model.set({
      selected: { cur, end: cur, isWhole: false },
      editing: { id: row.id, c: cur.c, draft: openDraft(column, row, typed) },
    });
    this.#reveal(cur.r, cur.c);
    if (typed) this.#searchSoon(typed);
  }

  #edited(): { row: R; column: Column<R, P>; draft: Draft<P> } | null {
    const { editing, rows } = this.#state;
    const row = editing && rows.find((x) => x.id === editing.id);
    const column = editing && this.#columns[editing.c];
    return row && column ? { row, column, draft: editing.draft } : null;
  }

  #setDraft(draft: Draft<P>) {
    const { editing } = this.#state;
    if (editing) this.#model.set({ editing: { ...editing, draft } });
  }

  #save(row: R, patch: P | null): string | undefined {
    const { cur } = this.#state.selected;
    const hasChange = patch !== null && Object.keys(patch).length > 0;
    const error = hasChange ? this.#model.edit([{ row, patch }]).errors[0] : undefined;
    if (error) return error;
    this.#model.set({ editing: null });
    if (row.isNew && hasChange) {
      this.#select(this.#spot(cur.r, cur.c));
      this.#reveal(this.#state.rows.length - 1, cur.c);
    }
    return undefined;
  }

  #commit(chosen?: Option<P>): string | undefined {
    const edited = this.#edited();
    if (!edited) return undefined;
    const { row, column, draft } = edited;
    const result = readDraft(column, row, draft, chosen);
    return "error" in result ? result.error : this.#save(row, result.patch);
  }

  #commitAndMove(move: Move, chosen?: Option<P>) {
    const error = this.#commit(chosen);
    const draft = this.#edited()?.draft;
    if (error) {
      if (draft) this.#setDraft({ ...draft, error });
      return;
    }
    this.focus();
    const { cur } = this.#state.selected;
    if (move === "next" || move === "previous") this.#tab(move === "previous");
    else if (move !== "stay") this.#go(cur.r + (move === "up" ? -1 : 1), cur.c);
  }

  settle() {
    if (!this.#state.editing) return;
    const error = this.#commit();
    if (!error) return;
    toast(`Not saved: ${error}`, "error");
    this.#model.set({ editing: null });
  }

  readonly onEditorType = (text: string) => {
    const edited = this.#edited();
    if (!edited) return;
    this.#setDraft(typeText(edited.draft, text));
    this.#searchSoon(text);
  };

  #searchSoon(text: string) {
    clearTimeout(this.#searching);
    if (!this.#edited()?.column.search || !text.trim()) return;
    this.#searching = setTimeout(() => void this.#search(text), SEARCH_AFTER_MS);
  }

  async #search(text: string) {
    const edited = this.#edited();
    if (!edited?.column.search || edited.draft.text !== text) return;
    const { row, column } = edited;
    const found = await edited.column.search(text, row).catch(() => null);
    const now = this.#edited();
    if (!found || now?.row.id !== row.id || now.column.key !== column.key) return;
    // Once someone moves through the list, it has to stay as it is.
    if (now.draft.text === text && now.draft.picked === null)
      this.#setDraft({ ...now.draft, found });
  }

  readonly onEditorBlur = (e: FocusEvent) => {
    // The box stays the active element when only the window loses focus, and then editing goes on.
    if (document.activeElement !== e.currentTarget) this.settle();
  };

  readonly onChoose = (option: Option<P>) => this.#commitAndMove("stay", option);

  readonly onCalendarButton = (e: MouseEvent) => {
    const edited = this.#edited();
    if (!edited) return;
    const { row, column, draft } = edited;
    if (hasMouse()) {
      this.#setDraft(toggleCalendar(column, row, draft));
      return;
    }
    const picker = e.currentTarget.parentElement?.querySelector<HTMLInputElement>(".cell-date");
    if (!picker) return;
    picker.value = draftDate(column, row, draft);
    picker.showPicker();
  };

  readonly onChooseDate = (date: string) => {
    const edited = this.#edited();
    if (!edited) return;
    this.#setDraft({ ...typeText(edited.draft, date) });
    this.#commitAndMove("stay");
  };

  readonly closeCalendar = () => {
    const draft = this.#edited()?.draft;
    if (draft?.calendar) this.#setDraft({ ...draft, calendar: null });
  };

  readonly onCalendarStep = (step: CalendarStep) => {
    const draft = this.#edited()?.draft;
    if (step === "closed") this.closeCalendar();
    else if ("chosen" in step) this.onChooseDate(step.chosen);
    else if (draft) this.#setDraft({ ...draft, calendar: step.state });
  };

  readonly onEditorKeyDown = (e: KeyboardEvent) => {
    const edited = this.#edited();
    if (!edited || e.nativeEvent.isComposing) return;
    const { column, draft } = edited;
    const step = draft.calendar && !e.altKey ? calendarKey(draft.calendar, e.key) : null;
    if (step) this.onCalendarStep(step);
    else if (e.key === "Escape") {
      this.#model.set({ editing: null });
      this.focus();
    } else if (e.key === "Enter") this.#commitAndMove("stay");
    else if (e.key === "Tab") this.#commitAndMove(e.shiftKey ? "previous" : "next");
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !draft.error) {
      const isDown = e.key === "ArrowDown";
      if (listedOptions(column, draft).length) {
        this.#setDraft(moveOption(column, draft, isDown ? 1 : -1));
      } else if (draft.isTypedOver) this.#commitAndMove(isDown ? "down" : "up");
      else return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  #write(block: Block<R>): string[] {
    const { blank } = this.#state;
    const { changes, problems } = readBlock(block, this.#columns, blank);
    return changes.length ? [...problems, ...this.#model.edit(changes).errors] : problems;
  }

  #report(problems: string[]) {
    if (problems.length) toast(skippedText(problems), "error");
  }

  #paste(text: string) {
    const { selected, rows } = this.#state;
    const { r1, c1 } = rangeOf(selected);
    const block = pastedBlock(text, selected, rows);
    this.#report(this.#write(block));
    const width = block.texts[0]?.length ?? 1;
    const end = this.#spot(r1 + block.targets.length - 1, c1 + width - 1);
    this.#select(this.#spot(r1, c1), end);
    const isLonger = block.targets.includes(null);
    this.#reveal(isLonger ? this.#state.rows.length - 1 : end.r, end.c);
  }

  #clear() {
    const { selected, rows } = this.#state;
    const targets = rowsIn(selected, rows);
    if (!targets.length) return;
    if (selected.isWhole) this.#model.remove(targets);
    else {
      const problems = this.#write(clearedBlock(rangeOf(selected), targets));
      this.#report([...new Set(problems)]);
    }
  }

  readonly #onClipboard = (e: ClipboardEvent) => {
    if (document.activeElement !== this.#table || !e.clipboardData) return;
    e.preventDefault();
    if (e.type === "paste") {
      if (!this.#isReadOnly) this.#paste(e.clipboardData.getData("text/plain"));
      return;
    }
    const { selected, rows } = this.#state;
    e.clipboardData.setData("text/plain", blockText(selected, rows, this.#columns));
    if (e.type === "cut" && !this.#isReadOnly && !selected.isWhole) this.#clear();
  };

  readonly onKeyDown = (e: KeyboardEvent) => {
    const { editing, rows, selected } = this.#state;
    if (editing || e.target !== this.#table || !rows.length) return;
    const { key } = e;
    if (this.#state.fillStart && key === "Escape") {
      e.preventDefault();
      this.#model.cancelFill();
      return;
    }
    const isMod = e.ctrlKey || e.metaKey;
    const isExtending = e.shiftKey;
    const { cur, end, isWhole } = selected;
    const from = isExtending ? end : cur;
    const wasLeaving = this.#isLeaving;
    this.#isLeaving = key === "Escape" || (wasLeaving && (key === "Tab" || key === "Shift"));

    const step = isMod ? FAR : 1;
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [-step, 0],
      ArrowDown: [step, 0],
      ArrowLeft: [0, -step],
      ArrowRight: [0, step],
    };
    const arrow = arrows[key];
    if (arrow) {
      this.#go(from.r + arrow[0], from.c + arrow[1], {
        isExtending,
        isWhole: isWhole && isExtending,
      });
    } else if (key === "Home" || key === "End") {
      const isHome = key === "Home";
      const r = isMod ? (isHome ? 0 : rows.length - 1) : from.r;
      this.#go(r, isHome ? 0 : this.#lastColumn, { isExtending });
    } else if (key === "PageUp" || key === "PageDown") {
      const height = this.#box?.clientHeight ?? 0;
      const page = Math.max(1, Math.floor(height / ROW_HEIGHT) - 2);
      this.#go(from.r + (key === "PageUp" ? -page : page), from.c, { isExtending });
    } else if (key === "Tab") {
      if (this.#isReadOnly || wasLeaving || !this.#tab(e.shiftKey)) return;
    } else if (key === "Enter" || key === "F2") this.#startEdit();
    else if (key === " " && isExtending) this.#go(cur.r, 0, { isWhole: true });
    else if (isMod && !e.altKey && key.toLowerCase() === "a") {
      this.#select(this.#spot(0, 0), this.#spot(rows.length - 1, this.#lastColumn));
    } else if (this.#isReadOnly) return;
    else if (isMod && !e.altKey) {
      const k = key.toLowerCase();
      if (k === "z" && !isExtending) void this.#model.source.undo();
      else if (k === "y" || k === "z") void this.#model.source.redo();
      else return;
    } else if (key === "Delete" || key === "Backspace") this.#clear();
    else if (key.length === 1 && !e.altKey) this.#startEdit(key);
    else return;
    e.preventDefault();
  };

  #locate(target: Element | null): { r: number; c: number } | null {
    const cell = target?.closest<HTMLTableCellElement>("td, th");
    const row = cell?.closest<HTMLTableRowElement>("tr[data-index]");
    if (!cell || !row || !this.#table?.contains(row)) return null;
    return { r: Number(row.dataset.index), c: cell.cellIndex - 1 };
  }

  readonly onPointerDown = (e: ReactPointerEvent) => {
    const target = e.target as Element;
    if (e.button !== 0 || e.pointerType === "touch" || this.#dragging) return;
    let at = this.#locate(target);
    if (!at) return;
    const onButton = target.closest("button");
    if (!onButton) e.preventDefault();
    if (this.#state.editing) {
      const id = this.#state.rows[at.r]?.id;
      this.settle();
      at = { ...at, r: this.#state.rows.findIndex((row) => row.id === id) };
    }
    if (onButton) {
      if (at.c <= this.#lastColumn) this.#go(at.r, at.c);
      return;
    }
    this.focus();
    if (target.classList.contains("fill-handle")) this.#dragFill(e.pointerId);
    else this.#dragSelection(e.pointerId, at.r, at.c, e.shiftKey);
  };

  #dragging: AbortController | null = null;

  #drag(pointerId: number, onOver: (r: number, c: number) => void, onStop?: () => void) {
    const drag = new AbortController();
    this.#dragging = drag;
    const { signal } = drag;
    signal.addEventListener(
      "abort",
      () => {
        this.#dragging = null;
      },
      { once: true },
    );
    if (this.#state.fillStart) {
      const unsubscribe = this.#model.store.subscribe((state) => {
        if (!state.fillStart) drag.abort();
      });
      signal.addEventListener("abort", unsubscribe, { once: true });
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const box = this.#box;
      if (!box) return;
      const view = box.getBoundingClientRect();
      if (e.clientY > view.bottom - 24) box.scrollTop += DRAG_SCROLL;
      else if (e.clientY < view.top + ROW_HEIGHT + 12) box.scrollTop -= DRAG_SCROLL;
      const over = this.#locate(
        document.elementFromPoint(
          clamp(e.clientX, view.left + 1, view.right - 20),
          clamp(e.clientY, view.top + ROW_HEIGHT + 1, view.bottom - 18),
        ),
      );
      if (over) onOver(over.r, clamp(over.c, 0, this.#lastColumn));
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      drag.abort();
      onStop?.();
    };
    document.addEventListener("pointermove", onMove, { signal });
    document.addEventListener("pointerup", stop, { signal });
    const cancel = () => {
      drag.abort();
      this.#model.cancelFill();
    };
    window.addEventListener("blur", cancel, { signal });
    document.addEventListener(
      "pointercancel",
      (e) => {
        if (e.pointerId === pointerId) cancel();
      },
      { signal },
    );
  }

  #dragSelection(pointerId: number, r: number, c: number, isExtending: boolean) {
    const isWhole = c < 0;
    this.#go(r, c, { isExtending, isWhole });
    this.#drag(pointerId, (overR, overC) => {
      const { end } = this.#state.selected;
      if (overR === end.r && (isWhole || overC === end.c)) return;
      this.#go(overR, overC, { isExtending: true, isWhole });
    });
  }

  #dragFill(pointerId: number) {
    this.#model.set({ fillStart: this.#state.selected });
    this.#drag(
      pointerId,
      (r) => {
        if (!this.#state.fillStart) return;
        const base = rangeOf(this.#state.fillStart);
        this.#select(this.#spot(base.r1, base.c1), this.#spot(Math.max(base.r2, r), base.c2));
      },
      () => {
        if (!this.#state.fillStart) return;
        const base = rangeOf(this.#state.fillStart);
        this.#model.set({ fillStart: null });
        const { rows, selected } = this.#state;
        const block = filledBlock(base, selected.end.r, rows, this.#columns);
        if (block.targets.length) this.#report(this.#write(block));
      },
    );
  }

  readonly onMouseDown = (e: MouseEvent) => {
    // React sends events from the dropdown and calendar here too. Pressing them mustn't take focus
    // from the cell.
    if (!this.#table?.contains(e.target as Node)) e.preventDefault();
  };

  readonly onDoubleClick = (e: MouseEvent) => {
    const target = e.target as Element;
    const at = this.#locate(target);
    const isCell = at && at.c >= 0 && at.c <= this.#lastColumn;
    if (isCell && !this.#state.editing && !target.closest("button")) this.#startEdit();
  };

  readonly onClick = (e: MouseEvent) => {
    const target = e.target as Element;
    const at = this.#locate(target);
    if (!at) return;
    const menu = target.closest("[data-row-menu]");
    const row = this.#state.rows[at.r];
    if (menu && row) {
      this.#go(at.r, 0, { isWhole: true });
      this.#model.open({ kind: "actions", rows: [row], anchor: menu, at: undefined });
      return;
    }
    const isTouch = (e.nativeEvent as globalThis.PointerEvent).pointerType === "touch";
    if (!isTouch || at.c > this.#lastColumn || target.closest("button, .cell-editor")) return;
    const { cur } = this.#state.selected;
    const isAgain = at.r === cur.r && at.c === cur.c;
    this.settle();
    this.focus();
    if (isAgain) this.#startEdit();
    else this.#go(at.r, Math.max(at.c, 0), { isWhole: at.c < 0 });
  };

  readonly onContextMenu = (e: MouseEvent) => {
    const { editing, rows, selected } = this.#state;
    const table = this.#table;
    if (editing || !table) return;
    const { cur } = selected;
    const isFromKeyboard = e.target === table;
    const at = isFromKeyboard ? cur : this.#locate(e.target as Element);
    const row = at && rows[at.r];
    if (!row || row.isNew) return;
    e.preventDefault();
    const cell = document.getElementById(cellId(row, this.#columns[at.c]));
    const edge = isFromKeyboard ? cell?.getBoundingClientRect() : undefined;
    const point = edge ? { x: edge.left, y: edge.bottom } : { x: e.clientX, y: e.clientY };
    const { r1, r2 } = rangeOf(selected);
    if (at.r < r1 || at.r > r2) this.#go(at.r, at.c, { isWhole: at.c < 0 });
    this.focus();
    // Nothing that viewers can do is for several rows.
    const chosen = this.#isReadOnly ? [row] : rowsIn(this.#state.selected, this.#state.rows);
    this.#model.open({ kind: "actions", rows: chosen, anchor: table, at: point });
  };

  readonly onSort = (key: string) => this.#model.changeSort(key);

  readonly onFilter = (key: string, anchor: HTMLElement) => {
    this.settle();
    this.#model.open({ kind: "filter", key, anchor });
  };
}
