import { changesTo } from "./changes";
import type { Plan } from "./edits";
import type { Edit, Kind, Records, RecordTypes } from "./model";

interface Form<K extends Kind> {
  kind: K;
  // What it's called in what the person is told, such as "transaction".
  noun: string;
  // As it was when the form opened.
  opened: RecordTypes[K];
  values: Partial<Omit<RecordTypes[K], "id">>;
  // What the server would otherwise choose, or keep, when these fields change. It has to be what the form shows.
  alongWith?: (changed: Partial<RecordTypes[K]>) => readonly (keyof RecordTypes[K])[];
  planEdit: (from: RecordTypes[K], patch: Partial<RecordTypes[K]>) => Plan;
}

// For a form that was open for a while. Someone else can have changed the record since, or the server, which raises
// what's reimbursable when a reimbursement is linked. Their changes stay, and the server refuses this one if it's to a
// field that they changed to something else.
export function planForm<K extends Kind>(form: Form<K>, records: Records): Plan {
  type T = RecordTypes[K];
  const { kind, noun, opened, planEdit } = form;
  const values = form.values as Partial<T>;
  const now = (records[kind] as ReadonlyMap<string, T>).get(opened.id);
  if (!now) return { error: `Someone has deleted this ${noun}.` };
  const changes = changesTo<T>(opened, values);
  if (!changes) return { id: opened.id, edit: null };
  const { patch, expected: before } = changes;
  for (const field of form.alongWith?.(patch) ?? []) {
    patch[field] = values[field] as T[keyof T];
    before[field] = opened[field];
  }
  const planned = planEdit(now, patch);
  if ("error" in planned) {
    const byItself = planEdit(opened, patch);
    if ("error" in byItself) return byItself;
    // The problem is with what someone else changed, which the form doesn't show.
    return { error: `Someone else has changed this ${noun}. Close it and open it again.` };
  }
  const { edit } = planned;
  if (edit?.op !== "update") return planned;
  const seen = { ...now, ...before };
  const expected = Object.fromEntries(
    Object.keys(edit.patch).map((field) => [field, seen[field as keyof T]]),
  );
  return { ...planned, edit: { ...edit, expected } as Edit };
}
