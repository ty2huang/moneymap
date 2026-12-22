// What a form changed in the record it was opened with, and what those fields held then, so that the
// server refuses to overwrite what someone else has saved in them since. Null if nothing changed.
export function changesTo<T extends object>(
  opened: T,
  values: Partial<T>,
): { patch: Partial<T>; expected: Partial<T> } | null {
  const patch: Partial<T> = {};
  const expected: Partial<T> = {};
  for (const field of Object.keys(values) as (keyof T)[]) {
    if (values[field] === opened[field]) continue;
    patch[field] = values[field];
    expected[field] = opened[field];
  }
  return Object.keys(patch).length ? { patch, expected } : null;
}
