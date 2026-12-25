import type { Edit, Kind, Patch, RecordTypes } from "./model";

export type Plan = { edit: Edit | null; id: string } | { error: string };

export function planOf<K extends Kind>(
  kind: K,
  isNew: boolean,
  before: RecordTypes[K],
  next: RecordTypes[K],
): Plan {
  const { id } = next;
  if (isNew) return { id, edit: { op: "create", kind, id, record: next } as Edit };
  const fields = Object.keys(next) as (keyof RecordTypes[K])[];
  const changed = fields.filter((field) => next[field] !== before[field]);
  if (!changed.length) return { id, edit: null };
  const patch = Object.fromEntries(changed.map((field) => [field, next[field]])) as Patch<K>;
  return { id, edit: { op: "update", kind, id, patch } as Edit };
}
