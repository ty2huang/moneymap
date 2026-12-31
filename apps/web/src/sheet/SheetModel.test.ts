import { beforeEach, describe, expect, test, vi } from "vitest";
import { SheetModel, type SheetScreen } from "./SheetModel";
import { rangeOf, rowsIn, spotAt } from "./selection";
import type { SheetRow, SheetSource } from "./types";

interface Row extends SheetRow {
  name: string;
}
type Patch = Partial<Row>;

const row = (id: string, date: string, name = id): Row => ({ id, date, name });

function makeSource(first: Row[]) {
  let rows = first;
  let listener = () => {};
  const columns = [
    {
      key: "date",
      label: "Date",
      width: 100,
      render: (x: Row) => x.date,
      text: (x: Row) => x.date,
      parse: (date: string) => ({ patch: { date } }),
      clear: () => null,
      sortBy: (x: Row) => x.date,
    },
    {
      key: "name",
      label: "Name",
      width: 100,
      render: (x: Row) => x.name,
      text: (x: Row) => x.name,
      parse: (name: string) => ({ patch: { name } }),
      clear: () => ({ name: "" }),
      filter: { text: (x: Row) => x.name },
      sortBy: (x: Row) => x.name,
    },
  ];
  const dataFrom = () => ({
    columns,
    rows,
    canEdit: true,
    startFrom: null,
    accountIds: ["cash"],
    makeBlank: (date: string): Row => ({ id: "new", date, name: "", isNew: true }),
  });
  let data = dataFrom();
  const change = (next: Row[], canEdit = true) => {
    rows = next;
    data = { ...dataFrom(), canEdit };
    listener();
  };
  const look = vi.fn();
  const source: SheetSource<Row, Patch> = {
    noun: "thing",
    sheet: "transactions",
    accountColumn: "account",
    read: () => data,
    subscribe(onChange) {
      listener = onChange;
      return () => {
        listener = () => {};
      };
    },
    look,
    accountOf: () => "cash",
    searchIn: (x) => [x.name],
    copyOf: ({ date, name }) => ({ date, name }),
    edit(changes) {
      const added = changes.filter((x) => x.row.isNew).map((_, i) => `added${rows.length + i}`);
      const ids = [...added];
      const edited = new Map(
        changes.map(({ row: from, patch }) => {
          const id = from.isNew ? (ids.shift() ?? "") : from.id;
          return [id, { ...from, ...patch, id, isNew: false }];
        }),
      );
      const kept = rows.map((x) => edited.get(x.id) ?? x);
      change([...kept, ...added.flatMap((id) => edited.get(id) ?? [])]);
      return { added, errors: [] };
    },
    remove(removed) {
      const gone = new Set(removed.map((x) => x.id));
      change(rows.filter((x) => !gone.has(x.id)));
    },
    open: () => false,
    undo: async () => {},
    redo: async () => {},
  };
  return { source, look, change, rows: () => rows };
}

function openSheet(first: Row[]) {
  const made = makeSource(first);
  const model = new SheetModel(made.source);
  const redraw = vi.fn((apply: () => void) => apply());
  const screen: SheetScreen = { redraw, focus: vi.fn(), goTo: vi.fn(), jump: vi.fn() };
  model.show(screen);
  model.store.subscribe(() => {});
  return { ...made, model, screen };
}

const idsIn = <P extends object>(model: SheetModel<Row, P>) => model.state.rows.map((x) => x.id);
const ROWS = [row("b", "2026-01-02"), row("a", "2026-01-01"), row("c", "2026-01-03")];
const DRAFT = {
  text: "",
  isTypedOver: false,
  isDirty: false,
  options: [],
  found: [],
  picked: null,
  error: null,
  calendar: null,
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

describe("a sheet", () => {
  test("can be typed in as soon as it opens, unless something is open over it", () => {
    const { model, screen } = openSheet(ROWS);
    expect(screen.focus).toHaveBeenCalledOnce();
    model.open({ kind: "form", row: model.state.blank });
    model.show(screen);
    expect(screen.focus).toHaveBeenCalledOnce();
  });

  test("doesn’t take the focus onto an existing row when its layout comes back", () => {
    const { model, screen } = openSheet(ROWS);
    model.changeView({ sort: { key: "name", dir: "asc" } });
    model.show(screen);
    expect(screen.jump).toHaveBeenLastCalledWith(false);
    expect(screen.focus).toHaveBeenCalledOnce();
  });

  test("follows changes from others, and keeps the selection on its row", () => {
    const { model, change } = openSheet(ROWS);
    expect(idsIn(model)).toEqual(["a", "b", "c", "new"]);
    const cur = { r: 1, c: 1, id: "b" };
    model.set({ selected: { cur, end: cur, isWhole: false } });

    change([...ROWS, row("early", "2025-12-31")]);
    expect(idsIn(model)).toEqual(["early", "a", "b", "c", "new"]);
    expect(model.state.selected.cur).toEqual({ r: 2, c: 1, id: "b" });
  });

  test.each([
    ["b", "e", "e", ["b"]],
    ["e", "b", "e", ["b"]],
    ["b", "e", "c", ["b", "d", "e"]],
  ])(
    "a selection from %s to %s never grows to other rows when %s is gone",
    (from, to, gone, left) => {
      const rows = ["a", "b", "c", "d", "e", "f", "g"].map((id, i) => row(id, `2026-01-0${i + 1}`));
      const { model, change } = openSheet(rows);
      const spotOf = (id: string) => spotAt(model.state.rows, idsIn(model).indexOf(id), 1);
      model.set({ selected: { cur: spotOf(from), end: spotOf(to), isWhole: true } });
      change(rows.filter((x) => x.id !== gone));
      expect(rowsIn(model.state.selected, model.state.rows).map((x) => x.id)).toEqual(left);
    },
  );

  describe("when other records change what a filter finds", () => {
    function openLacking(first: string[]) {
      const made = makeSource(ROWS);
      const read = made.source.read;
      const lacking = (found: string[]) => [
        {
          key: "lacking",
          label: "Lacking",
          filter: {
            keysOf: ({ id, name }: Row) => (found.includes(id) && name !== "done" ? ["yes"] : []),
          },
        },
      ];
      let hiddenFilters = lacking(first);
      let data = { ...read(), hiddenFilters };
      made.source.read = () => data;
      const model = new SheetModel(made.source, { lacking: { keys: ["yes"] } });
      model.store.subscribe(() => {});
      const change = (rows: Row[], found?: string[]) => {
        if (found) hiddenFilters = lacking(found);
        data = { ...data, rows, hiddenFilters };
        made.change(rows);
      };
      return { model, change };
    }
    const doneB = ROWS.map((x) => (x.id === "b" ? { ...x, name: "done" } : x));

    test("shows the rows that it finds now, and not those it only found before", () => {
      const { model, change } = openLacking(["b", "c"]);
      expect(idsIn(model)).toEqual(["b", "c", "new"]);
      change(ROWS, ["a", "c"]);
      expect(idsIn(model)).toEqual(["a", "c", "new"]);
      change(ROWS, ["b", "c"]);
      expect(idsIn(model)).toEqual(["b", "c", "new"]);
    });

    test("keeps a row that an edit made it lose", () => {
      const { model, change } = openLacking(["b", "c"]);
      change(doneB);
      expect(idsIn(model)).toEqual(["b", "c", "new"]);
      change(doneB, ["a", "b"]);
      expect(idsIn(model)).toEqual(["a", "b", "new"]);
    });

    test("keeps the row that someone is typing in", () => {
      const { model, change } = openLacking(["b", "c"]);
      model.set({ editing: { id: "b", c: 1, draft: DRAFT } });
      change(ROWS, ["a"]);
      expect(idsIn(model)).toEqual(["a", "b", "new"]);
      expect(model.state.editing?.id).toBe("b");
    });
  });

  test("tells the others what’s selected", () => {
    const { model, look } = openSheet(ROWS);
    expect(look).toHaveBeenLastCalledWith({ recordId: "a", column: "date" });
    const cur = { r: 1, c: 1, id: "b" };
    model.set({ selected: { cur, end: cur, isWhole: false } });
    expect(look).toHaveBeenLastCalledWith({ recordId: "b", column: "name" });
    model.set({ selected: { cur, end: cur, isWhole: true } });
    expect(look).toHaveBeenLastCalledWith({ recordId: "b", column: "" });
    const blank = { r: 3, c: 1, id: "new" };
    model.set({ selected: { cur: blank, end: blank, isWhole: false } });
    expect(look).toHaveBeenLastCalledWith(null);
  });

  test("puts an added row above the blank one, whatever its date, in one redraw", () => {
    const { model, screen } = openSheet(ROWS);
    model.edit([{ row: model.state.blank, patch: { date: "2025-01-01", name: "x" } }]);
    expect(idsIn(model)).toEqual(["a", "b", "c", "added3", "new"]);
    expect(screen.redraw).toHaveBeenCalledTimes(1);
  });

  test.each(["deletion", "disconnect"])(
    "closes the editor and focuses the grid after a %s",
    (cause) => {
      const { model, screen, change } = openSheet(ROWS);
      model.set({ editing: { id: "b", c: 1, draft: DRAFT } });
      change([...ROWS]);
      expect(model.state.editing?.id).toBe("b");
      vi.mocked(screen.focus).mockClear();
      if (cause === "deletion") change(ROWS.filter((x) => x.id !== "b"));
      else change(ROWS, false);
      expect(model.state.editing).toBeNull();
      expect(screen.focus).toHaveBeenCalledOnce();
    },
  );

  test.each(["detach", "disconnect", "cancel"])(
    "%s restores the selection before a fill",
    (cause) => {
      const { model, screen, change } = openSheet(ROWS);
      const detach = model.show(screen);
      const records = () => model.state.rows.filter((row) => !row.isNew);
      const before = records();
      const cur = spotAt(model.state.rows, 0, 1);
      const original = { cur, end: cur, isWhole: false };
      model.set({
        fillStart: original,
        selected: { ...original, end: spotAt(model.state.rows, 2, 1) },
      });
      if (cause === "detach") detach();
      else if (cause === "disconnect") change(ROWS, false);
      else model.cancelFill();
      expect(model.state.fillStart).toBeNull();
      expect(model.state.selected).toEqual(original);
      expect(records()).toEqual(before);
    },
  );

  test("a fill cannot expand to a new row another device inserts between its endpoints", () => {
    const rows = ["a", "b", "c", "d", "e"].map((id, i) => row(id, `2026-01-0${i + 2}`));
    const { model, change } = openSheet(rows);
    const cur = spotAt(model.state.rows, 3, 1);
    const original = { cur, end: cur, isWhole: false };
    model.set({
      fillStart: original,
      selected: { ...original, end: spotAt(model.state.rows, 4, 1) },
    });
    change([...rows, row("d2", "2026-01-05")]);
    expect(idsIn(model).slice(3, 6)).toEqual(["d", "d2", "e"]);
    expect(model.state.fillStart).toBeNull();
    expect(model.state.selected.cur).toEqual({ id: "d", r: 3, c: 1 });
    expect(model.state.selected.end).toEqual(model.state.selected.cur);
  });

  test("a disconnect with no cell open leaves focus alone", () => {
    const { screen, change } = openSheet(ROWS);
    vi.mocked(screen.focus).mockClear();
    change(ROWS, false);
    expect(screen.focus).not.toHaveBeenCalled();
  });

  test("keeps an added row that doesn’t fit the filter until the filter changes", () => {
    const { model, screen } = openSheet(ROWS);
    model.setFilter("name", { q: "a" });
    expect(screen.jump).toHaveBeenLastCalledWith(true);
    model.edit([{ row: model.state.blank, patch: { name: "zed" } }]);
    expect(idsIn(model)).toEqual(["a", "added3", "new"]);
    model.setFilter("name", { q: "b" });
    expect(idsIn(model)).toEqual(["b", "new"]);
  });

  test("sorting again by the same column turns it around", () => {
    const { model, screen } = openSheet(ROWS);
    model.changeSort("name");
    expect(idsIn(model)).toEqual(["a", "b", "c", "new"]);
    model.changeSort("name");
    expect(idsIn(model)).toEqual(["c", "b", "a", "new"]);
    expect(screen.jump).toHaveBeenLastCalledWith(false);
  });

  test("closing one popup leaves another that took its place", () => {
    const { model } = openSheet(ROWS);
    const anchor = document.createElement("button");
    model.open({ kind: "columns", anchor });
    const first = model.state.popup;
    model.open({ kind: "filter", key: "name", anchor });
    if (first) model.close(first);
    expect(model.state.popup?.kind).toBe("filter");
  });

  test("duplicates go last and get selected", () => {
    const { model, screen, rows } = openSheet(ROWS);
    model.duplicate(ROWS.slice(0, 2));
    expect(rows().slice(3)).toMatchObject([{ name: "b" }, { name: "a" }]);
    expect(screen.goTo).toHaveBeenCalledWith("added4");
    expect(rangeOf(model.state.selected).r1).toBeGreaterThanOrEqual(0);
  });
});
