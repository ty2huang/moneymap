import type { ChangeSet, Edit, Kind, Records } from "./model";

type Fields = Record<string, unknown>;

export type SheetName = "transactions" | "transfers" | "investments";

const SHEETS = {
  transaction: "transactions",
  reimbursement: "transactions",
  transfer: "transfers",
  trade: "investments",
} as const satisfies Partial<Record<Kind, SheetName>>;
type UndoableKind = keyof typeof SHEETS;

type StepChange =
  | { kind: UndoableKind; id: string; what: "fields"; was: Fields; now: Fields }
  | { kind: UndoableKind; id: string; what: "added"; now: Fields }
  | { kind: UndoableKind; id: string; what: "deleted"; was: Fields };
export type Step = StepChange[];

export interface Left {
  what: "cell" | "row" | "link";
  // Who changed it, or who deleted it if gone is set.
  by?: string | undefined;
  gone?: boolean;
  // The rule that taking it back would break.
  reason?: string;
}

const isUndoable = (kind: Kind): kind is UndoableKind => kind in SHEETS;

// Fields that mean nothing without each other are undone together: T on the NYSE is another company than T on the TSX.
const PAIRS: Partial<Record<Kind, readonly string[]>> = { trade: ["symbol", "exchange"] };
const withPair = (kind: Kind, field: string): readonly string[] =>
  PAIRS[kind]?.includes(field) ? PAIRS[kind] : [field];

// The sheet that edits these records and can undo it.
export const sheetOf = (kind: Kind): SheetName | null => (isUndoable(kind) ? SHEETS[kind] : null);
export const sheetsOf = (changes: readonly { kind: Kind }[]) => [
  ...new Set(changes.flatMap(({ kind }) => sheetOf(kind) ?? [])),
];
export const isOn = (step: Step, sheets: readonly SheetName[]) =>
  sheetsOf(step).some((sheet) => sheets.includes(sheet));

export const sameFields = (a: object, b: object) =>
  Object.entries(a).every(([field, value]) => (b as Fields)[field] === value);

// before: the records just before this change set was applied.
export function stepOf({ changes }: ChangeSet, before: Records): Step {
  return changes.flatMap(({ kind, id, op, record }): Step => {
    if (!isUndoable(kind)) return [];
    const now = { ...record } as Fields;
    const was = before[kind].get(id) as Fields | undefined;
    if (op === "delete") return [{ kind, id, what: "deleted", was: was ?? now }];
    if (!was) return [{ kind, id, what: "added", now }];
    const changed = Object.keys(now).filter((field) =>
      withPair(kind, field).some((x) => now[x] !== was[x]),
    );
    if (!changed.length) return [];
    const pick = (from: Fields) => Object.fromEntries(changed.map((field) => [field, from[field]]));
    return [{ kind, id, what: "fields", was: pick(was), now: pick(now) }];
  });
}

// Adds later changes to the steps that changed the given field of the same records. Those that have no such step are left
// out, as are those made after someone else's change: undoing the step would take that back too.
export function joinStep(steps: readonly Step[], later: Step, field: string): Step[] {
  const joined = [...steps];
  for (const change of later) {
    if (change.what !== "fields") continue;
    const { kind, id, was, now } = change;
    const isCause = (x: StepChange) =>
      x.kind === kind &&
      x.id === id &&
      x.what !== "deleted" &&
      field in x.now &&
      Object.keys(was).every((shared) => !(shared in x.now) || x.now[shared] === was[shared]);
    const at = joined.findLastIndex((step) => step.some(isCause));
    joined[at] &&= joined[at].map((x) => {
      if (!isCause(x) || x.what === "deleted") return x;
      const next = { ...x, now: { ...x.now, ...now } };
      return next.what === "fields" ? { ...next, was: { ...was, ...next.was } } : next;
    });
  }
  return joined;
}

export class Touched {
  #by = new Map<string, string>();

  note({ changes, userId }: ChangeSet, before: Records) {
    for (const { kind, id, op, record } of changes) {
      const was = before[kind].get(id) as Fields | undefined;
      if (op !== "update" || !was) this.#by.set(id, userId);
      for (const [field, value] of Object.entries(record)) {
        if (value !== was?.[field]) this.#by.set(`${id} ${field}`, userId);
      }
    }
  }
  record = (id: string) => this.#by.get(id);
  field = (id: string, field: string) => this.#by.get(`${id} ${field}`);
}

export function takeBack(step: Step, records: Records, touched: Touched) {
  const edits: Edit[] = [];
  const left: Left[] = [];
  const unlinked = new Set<string>();

  const add = (edit: object) => edits.push(edit as Edit);

  function restoreFields({ kind, id, was, now }: Extract<StepChange, { what: "fields" }>) {
    const row = records[kind].get(id) as Fields | undefined;
    if (!row) {
      left.push({
        what: kind === "reimbursement" ? "link" : "row",
        by: touched.record(id),
        gone: true,
      });
      return;
    }
    const patch: Fields = {};
    const expected: Fields = {};
    for (const field of Object.keys(now)) {
      if (withPair(kind, field).every((x) => row[x] === now[x])) {
        patch[field] = was[field];
        expected[field] = now[field];
      } else if (row[field] !== now[field]) {
        left.push({
          what: kind === "reimbursement" ? "link" : "cell",
          by: touched.field(id, field),
        });
      }
    }
    if (Object.keys(patch).length) add({ op: "update", kind, id, patch, expected });
  }

  function removeRow({ kind, id, now }: Extract<StepChange, { what: "added" }>) {
    const what = kind === "reimbursement" ? "link" : "row";
    const row = records[kind].get(id) as Fields | undefined;
    if (!row) {
      left.push({ what, by: touched.record(id), gone: true });
      return;
    }
    const changed = Object.keys(now).find((field) => row[field] !== now[field]);
    if (changed) {
      left.push({ what, by: touched.field(id, changed) });
      return;
    }
    if (kind === "transaction") {
      const link = [...records.reimbursement.values()].find(
        (l) => (l.expenseId === id || l.depositId === id) && !unlinked.has(l.id),
      );
      if (link) {
        left.push({ what, by: touched.record(link.id) });
        return;
      }
    } else if (kind === "reimbursement") unlinked.add(id);
    add({ op: "delete", kind, id, expected: now });
  }

  function restoreRow({ kind, id, was }: Extract<StepChange, { what: "deleted" }>) {
    if (!records[kind].has(id)) add({ op: "create", kind, id, record: was });
  }

  // The server checks its rules after each edit, so links are lowered before their transactions
  // change and raised after.
  const links = step.filter((x) => x.kind === "reimbursement");
  const raises = (x: StepChange) =>
    x.what === "deleted" || (x.what === "fields" && Number(x.was.amount) > Number(x.now.amount));
  const rows = step.filter((x) => x.kind !== "reimbursement");
  const run = (x: StepChange) => {
    if (x.what === "fields") restoreFields(x);
    else if (x.what === "added") removeRow(x);
    else restoreRow(x);
  };
  links.filter((x) => !raises(x)).forEach(run);
  rows.filter((x) => x.what === "deleted").forEach(run);
  rows.filter((x) => x.what === "fields").forEach(run);
  rows.filter((x) => x.what === "added").forEach(run);
  links.filter(raises).forEach(run);
  return { edits, left };
}
