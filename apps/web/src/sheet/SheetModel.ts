import type { RecordSpot } from "@moneymap/client/data/presence";
import type { ColumnFilter, Filters } from "@moneymap/client/lib/filters";
import { startMonths } from "@moneymap/client/lib/months";
import { whileUsed } from "@moneymap/client/lib/whileUsed";
import { flushSync } from "react-dom";
import { createStore } from "zustand/vanilla";
import { PHONE } from "../ui/media";
import { toast } from "../ui/toast";
import { type Arrangement, arrange, comparerOf } from "./arrange";
import { blankRow } from "./blankRow";
import type { Draft } from "./draft";
import { filtersIn, matchesFilter } from "./filters";
import { deletedText } from "./messages";
import { followRows, nothing, type Selected } from "./selection";
import type { Change, Edited, SheetData, SheetRow, SheetSource, Sort } from "./types";

const BY_DATE: Sort = { key: "date", dir: "asc" };
const NEWEST_FIRST: Sort = { key: "date", dir: "desc" };
export const DAY_LIST_STEP = 200;

export interface View {
  q: string;
  filters: Filters;
  sort: Sort;
}

export interface Editing<P> {
  id: string;
  c: number;
  draft: Draft<P>;
}

export type Popup<R> =
  | { kind: "filter"; key: string; anchor: Element }
  | { kind: "columns"; anchor: Element }
  | { kind: "actions"; rows: R[]; anchor: Element; at: { x: number; y: number } | undefined }
  | { kind: "form" | "history"; row: R };

export interface SheetScreen {
  redraw: (apply: () => void) => void;
  focus: () => void;
  goTo: (id: string) => void;
  jump: (toEnd: boolean) => void;
}

interface Inputs<R, P> {
  data: SheetData<R, P>;
  isPhone: boolean;
  view: View;
  added: readonly string[];
}

interface Extras<R, P> {
  selected: Selected;
  editing: Editing<P> | null;
  fillStart: Selected | null;
  popup: Popup<R> | null;
  dayLimit: number;
}

export interface SheetState<R, P> extends Inputs<R, P>, Extras<R, P> {
  arrangement: Arrangement;
  shown: R[];
  blank: R;
  rows: R[];
}

export const startsAtEnd = ({ sort }: View) => sort.key === "date" && sort.dir === "asc";

export class SheetModel<R extends SheetRow, P extends object> {
  readonly source: SheetSource<R, P>;
  readonly #phone = window.matchMedia(PHONE);
  readonly #store;
  readonly store;
  #screen: SheetScreen;
  #isEditing = false;

  // With filters, it opens on them instead of on the household's start date.
  constructor(source: SheetSource<R, P>, filters?: Filters) {
    this.source = source;
    this.#screen = this.#days;
    const data = source.read();
    const date = this.#startFilter(data);
    const view: View = { q: "", filters: filters ?? (date ? { date } : {}), sort: BY_DATE };
    const inputs = { data, isPhone: this.#phone.matches, view, added: [] };
    const extras: Extras<R, P> = {
      selected: nothing,
      editing: null,
      fillStart: null,
      popup: null,
      dayLimit: DAY_LIST_STEP,
    };
    this.#store = createStore<SheetState<R, P>>(() => this.#derive(null, inputs, extras));
    this.store = whileUsed(this.#store, () => this.#start());
  }

  get state(): SheetState<R, P> {
    return this.#store.getState();
  }

  get screen(): SheetScreen {
    return this.#screen;
  }

  show(screen: SheetScreen): () => void {
    this.#screen = screen;
    const isOnBlank = startsAtEnd(this.state.view);
    screen.jump(isOnBlank);
    // So that people can type right after they open the page. In another order it starts on an
    // existing row, which typing would change.
    if (isOnBlank && !this.state.popup) screen.focus();
    return () => {
      if (this.#screen !== screen) return;
      this.#screen = this.#days;
      this.cancelFill();
    };
  }

  #start() {
    const { data, isPhone } = this.state;
    const now = { data: this.source.read(), isPhone: this.#phone.matches };
    if (now.data !== data || now.isPhone !== isPhone) this.#store.setState(this.#after(now));
    const onPhoneChange = () => this.set({ isPhone: this.#phone.matches, editing: null });
    this.#phone.addEventListener("change", onPhoneChange);
    const unsubscribe = this.source.subscribe(() => this.#follow());
    const look = () => this.source.look(this.#spot());
    const stopLooking = this.#store.subscribe(look);
    look();
    return () => {
      stopLooking();
      this.#phone.removeEventListener("change", onPhoneChange);
      unsubscribe();
    };
  }

  #spot(): RecordSpot | null {
    const { popup, isPhone, rows, selected, data } = this.state;
    const isInForm = popup?.kind === "form";
    const row = isInForm ? popup.row : isPhone ? undefined : rows[selected.cur.r];
    if (!row || row.isNew) return null;
    const column = isInForm || selected.isWhole ? undefined : data.columns[selected.cur.c];
    return { recordId: row.id, column: column?.key ?? "" };
  }

  #follow() {
    const data = this.source.read();
    if (this.#isEditing || data === this.state.data) return;
    const { editing } = this.state;
    if (!data.canEdit && this.state.data.canEdit) {
      this.#draw(this.#after({ data, editing: null, ...this.#withoutFill() }));
      if (editing) {
        toast("Editing stopped. The unfinished cell wasn’t saved.", "info");
        this.#screen.focus();
      }
      return;
    }
    const next = this.#after({ data });
    const isGone = editing !== null && !next.rows.some((row) => row.id === editing.id);
    this.#draw(isGone ? { ...next, editing: null } : next);
    if (!isGone) return;
    toast("Someone deleted the row you were editing.", "info");
    this.#screen.focus();
  }

  #withoutFill() {
    return { selected: this.state.fillStart ?? this.state.selected, fillStart: null };
  }

  cancelFill() {
    if (this.state.fillStart) this.set(this.#withoutFill());
  }

  set(patch: Partial<Inputs<R, P> & Extras<R, P>>) {
    this.#draw(this.#after(patch));
  }

  #draw(next: SheetState<R, P>) {
    const apply = () => this.#store.setState(next);
    if (next.rows === this.state.rows) apply();
    else this.#screen.redraw(apply);
  }

  #after(patch: Partial<Inputs<R, P> & Extras<R, P>>): SheetState<R, P> {
    const next = { ...this.state, ...patch };
    return this.#derive(this.state, next, next);
  }

  #derive(
    was: SheetState<R, P> | null,
    { data, isPhone, view, added }: Inputs<R, P>,
    { selected, editing, fillStart, popup, dayLimit }: Extras<R, P>,
  ): SheetState<R, P> {
    const isSame =
      was?.data === data && was.isPhone === isPhone && was.view === view && was.added === added;
    const listed = isSame ? was : this.#list(was, { data, isPhone, view, added }, editing);
    // Following just the endpoints of a fill could include a row another device inserted between them.
    if (
      fillStart &&
      was &&
      listed.arrangement !== was.arrangement &&
      (listed.arrangement.length !== was.arrangement.length ||
        listed.arrangement.some((id, index) => id !== was.arrangement[index]))
    ) {
      selected = fillStart;
      fillStart = null;
    }
    return {
      data,
      isPhone,
      view,
      added,
      arrangement: listed.arrangement,
      shown: listed.shown,
      blank: listed.blank,
      rows: listed.rows,
      selected: followRows(selected, listed.rows),
      editing,
      fillStart: fillStart && followRows(fillStart, listed.rows),
      popup,
      dayLimit,
    };
  }

  #list(
    was: SheetState<R, P> | null,
    { data, isPhone, view, added }: Inputs<R, P>,
    editing: Editing<P> | null,
  ) {
    const isSameView = was?.view === view && was.isPhone === isPhone;
    const shownView = isPhone ? { ...view, sort: NEWEST_FIRST } : view;
    const { sort } = shownView;
    const sortColumn = data.columns.find((col) => col.key === sort.key);
    const isArranged =
      isSameView &&
      was.data.rows === data.rows &&
      // Which rows these find can depend on other records, such as categories.
      was.data.hiddenFilters === data.hiddenFilters &&
      was.added === added;
    const arrangement = isArranged
      ? was.arrangement
      : arrange(isSameView ? this.#stillFound(was, data, editing) : null, data.rows, {
          fits: (row) => this.fits(row, view, { data }),
          compare: comparerOf<R>(
            (row) => sortColumn?.sortBy(row) ?? null,
            sort.dir,
            sort.key === "date",
          ),
          added,
        });
    const byId = new Map(data.rows.map((row) => [row.id, row]));
    const shown = isArranged ? was.shown : arrangement.flatMap((id) => byId.get(id) ?? []);
    const blank = blankRow(this.source, data, view.filters, shown, added.at(-1));
    return {
      arrangement,
      shown,
      blank,
      rows: data.canEdit && !isPhone ? [...shown, blank] : shown,
    };
  }

  // Rows that stopped fitting because they were edited keep their places. Rows that the filters
  // themselves no longer find don't, unless someone is typing in them.
  #stillFound(
    { data: before, view, shown, arrangement }: SheetState<R, P>,
    data: SheetData<R, P>,
    editing: Editing<P> | null,
  ): Arrangement {
    if (before.hiddenFilters === data.hiddenFilters) return arrangement;
    const lost = new Set(
      shown
        .filter(
          (row) =>
            row.id !== editing?.id &&
            this.fits(row, view, { data: before }) &&
            !this.fits(row, view, { data }),
        )
        .map((row) => row.id),
    );
    return arrangement.filter((id) => !lost.has(id));
  }

  fits(
    row: R,
    { q, filters }: View = this.state.view,
    { data = this.state.data, except }: { data?: SheetData<R, P>; except?: string } = {},
  ): boolean {
    const isIn = filtersIn(data).every(({ key, filter: spec }) => {
      const filter = filters[key];
      return key === except || !filter || !spec || matchesFilter(spec, filter, row);
    });
    const text = q.trim().toLowerCase();
    return isIn && (!text || this.source.searchIn(row).some((s) => s.toLowerCase().includes(text)));
  }

  #startFilter({ startFrom, rows }: SheetData<R, P>): ColumnFilter | null {
    const dates = rows.map((row) => row.date);
    const months = startMonths(startFrom, dates);
    return months && { months };
  }

  startFilter(): ColumnFilter | null {
    return this.#startFilter(this.state.data);
  }

  changeView(patch: Partial<View>) {
    const { view, shown, added } = this.state;
    const { noun } = this.source;
    const next = { ...view, ...patch };
    const hidden = shown.filter(
      (row) => added.includes(row.id) && !this.fits(row) && !this.fits(row, next),
    );
    const last = hidden.at(-1);
    if (last) {
      const what =
        hidden.length === 1
          ? `The ${noun} you added is`
          : `${hidden.length} ${noun}s you added are`;
      this.#offerToShow(`${what} hidden by your filters.`, last.id);
    }
    this.set({ view: next, added: [] });
    this.#screen.jump(startsAtEnd(next));
  }

  #offerToShow(message: string, id: string) {
    toast(message, "info", {
      label: "Show it",
      onClick: () => {
        this.set({ view: { ...this.state.view, q: "", filters: {} }, added: [] });
        this.#screen.goTo(id);
      },
    });
  }

  setFilter(key: string, filter: ColumnFilter | null) {
    const { [key]: _, ...others } = this.state.view.filters;
    this.changeView({ filters: filter ? { ...others, [key]: filter } : others });
  }

  clearFilters() {
    this.changeView({ q: "", filters: {} });
    this.#screen.focus();
  }

  changeSort(key: string) {
    const { data, view } = this.state;
    const first = data.columns.find((col) => col.key === key)?.isHighFirst ? "desc" : "asc";
    const other = first === "asc" ? "desc" : "asc";
    const isAgain = view.sort.key === key && view.sort.dir === first;
    this.changeView({ sort: { key, dir: isAgain ? other : first } });
  }

  open(popup: Popup<R>) {
    this.set({ popup });
  }

  // A menu item can open another popup just before its menu closes, and that one has to stay.
  close(popup: Popup<R>) {
    if (this.state.popup === popup) this.set({ popup: null });
  }

  edit(changes: Change<R, P>[]): Edited {
    if (!this.state.data.canEdit) return { added: [], errors: ["You can’t edit right now."] };
    // The source reports the change before it returns the new rows' ids. Following it at once
    // would sort those rows by date instead of putting them last.
    this.#isEditing = true;
    let edited: Edited;
    try {
      edited = this.source.edit(changes);
    } finally {
      this.#isEditing = false;
    }
    const { added } = this.state;
    this.set({
      data: this.source.read(),
      added: edited.added.length ? [...added, ...edited.added] : added,
    });
    return edited;
  }

  remove(rows: R[]) {
    if (!this.state.data.canEdit) return;
    this.source.remove(rows);
    toast(deletedText(rows.length, this.source.noun, this.state.isPhone), "info");
    this.#screen.focus();
  }

  duplicate(rows: R[]) {
    const { blank } = this.state;
    const { added, errors } = this.edit(
      rows.map((row) => ({ row: blank, patch: this.source.copyOf(row) })),
    );
    if (errors[0]) toast(errors[0], "error");
    const last = added.at(-1);
    if (last) this.#screen.goTo(last);
  }

  addRow() {
    const { isPhone, blank } = this.state;
    if (isPhone) this.open({ kind: "form", row: blank });
    else this.#screen.goTo(blank.id);
  }

  noteSaved(id: string, message: string) {
    const row = this.state.data.rows.find((x) => x.id === id);
    if (!row) return;
    if (this.fits(row)) toast(message);
    else this.#offerToShow(`${message}, but your filters hide it.`, id);
  }

  readonly #days: SheetScreen = {
    redraw: (apply) => flushSync(apply),
    focus: () => {},
    jump: () => {},
    goTo: (id) => {
      const at = this.state.shown.findIndex((row) => row.id === id);
      if (at < 0) return;
      if (at >= this.state.dayLimit) {
        flushSync(() => this.set({ dayLimit: at + DAY_LIST_STEP }));
      }
      const item = document.getElementById(`day-${id}`);
      item?.scrollIntoView({ block: "center" });
      item?.focus({ preventScroll: true });
    },
  };
}
