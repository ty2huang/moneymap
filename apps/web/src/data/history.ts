/*
 * Undo and redo. Everyone has their own, kept until the page reloads, and it only takes back what they did themselves.
 *
 * A step is one saved edit, such as a paste: the fields it changed, and the rows it added or deleted. Taking it back leaves
 * alone anything that has changed since, and the server checks again in case a change is still on its way here.
 */
import type { ChangeSet, Edit, EditableKind, Kind, Records } from "./model";

type Fields = Record<string, unknown>;

type StepChange =
  | { kind: EditableKind; id: string; what: "fields"; was: Fields; now: Fields }
  | { kind: EditableKind; id: string; what: "added"; now: Fields }
  | { kind: EditableKind; id: string; what: "deleted"; was: Fields };
export type Step = StepChange[];

/** Something undo left alone. by: who changed it, or deleted it if gone. reason: the rule it would break, if that's why. */
export interface Left {
  what: "cell" | "row" | "link";
  by?: string | undefined;
  gone?: boolean;
  reason?: string;
}

const isEditable = (kind: Kind): kind is EditableKind =>
  kind === "transaction" || kind === "reimbursement";

export const sameFields = (a: object, b: object) =>
  Object.entries(a).every(([field, value]) => (b as Fields)[field] === value);

/** What a saved edit did. before: the records as they were just before it. */
export function stepOf({ changes }: ChangeSet, before: Records): Step {
  return changes.flatMap(({ kind, id, op, record }): Step => {
    if (!isEditable(kind)) return [];
    const now = { ...record } as Fields;
    const was = before[kind].get(id) as Fields | undefined;
    if (op === "delete") return [{ kind, id, what: "deleted", was: was ?? now }];
    if (!was) return [{ kind, id, what: "added", now }];
    const changed = Object.keys(now).filter((field) => now[field] !== was[field]);
    if (!changed.length) return [];
    const pick = (from: Fields) => Object.fromEntries(changed.map((field) => [field, from[field]]));
    return [{ kind, id, what: "fields", was: pick(was), now: pick(now) }];
  });
}

/** Remembers who last changed each field, and who added or deleted each record. */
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

/** The edits that take a step back, in an order the server's rules allow, and what has to be left alone. */
export function takeBack(step: Step, records: Records, touched: Touched) {
  const edits: Edit[] = [];
  const left: Left[] = [];
  const unlinked = new Set<string>();

  const add = (edit: object) => edits.push(edit as Edit);

  function restoreFields({ kind, id, was, now }: Extract<StepChange, { what: "fields" }>) {
    const row = records[kind].get(id) as Fields | undefined;
    if (!row) {
      left.push({
        what: kind === "transaction" ? "row" : "link",
        by: touched.record(id),
        gone: true,
      });
      return;
    }
    const patch: Fields = {};
    const expected: Fields = {};
    for (const field of Object.keys(now)) {
      if (row[field] === now[field]) {
        patch[field] = was[field];
        expected[field] = now[field];
      } else {
        left.push({ what: kind === "transaction" ? "cell" : "link", by: touched.field(id, field) });
      }
    }
    if (Object.keys(patch).length) add({ op: "update", kind, id, patch, expected });
  }

  function removeRow({ kind, id, now }: Extract<StepChange, { what: "added" }>) {
    const what = kind === "transaction" ? "row" : "link";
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
    } else unlinked.add(id);
    add({ op: "delete", kind, id, expected: now });
  }

  function restoreRow({ kind, id, was }: Extract<StepChange, { what: "deleted" }>) {
    if (!records[kind].has(id)) add({ op: "create", kind, id, record: was });
  }

  /* Links are lowered or removed before their transactions change, and raised or restored after. */
  const links = step.filter((x) => x.kind === "reimbursement");
  const raises = (x: StepChange) =>
    x.what === "deleted" || (x.what === "fields" && Number(x.was.amount) > Number(x.now.amount));
  const rows = step.filter((x) => x.kind === "transaction");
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
