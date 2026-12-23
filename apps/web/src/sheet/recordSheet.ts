import { type Household, saveEdits, startFor, takeStep } from "../app/household";
import type { SheetName } from "../data/history";
import type { Account, Edit, Kind, Patch, Records, RecordTypes } from "../data/model";
import type { Change, Edited, SheetData, SheetRow, SheetSource } from "./types";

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

export const sortedAccounts = (account: Records["account"]): Account[] =>
  [...account.values()].sort((a, b) => a.name.localeCompare(b.name));

export function sheetSettings({ householdSettings }: Records, sheet: SheetName) {
  const own = householdSettings.values().next().value;
  return {
    home: own?.currency ?? "CAD",
    startFrom: startFor(own, sheet),
  };
}

// The parts of a sheet's source that only depend on which records it has.
export function recordSheet<R extends SheetRow, P, D extends SheetData<R, P>>(
  household: Household,
  sheet: SheetName,
  kind: Kind,
  read: () => D,
  plan: (row: R, patch: P, records: Records) => Plan,
): Pick<SheetSource<R, P>, "sheet" | "subscribe" | "look" | "undo" | "redo" | "edit" | "remove"> & {
  read: () => D;
} {
  const { client } = household;
  return {
    sheet,
    read,
    subscribe: client.store.subscribe,
    look: (spot) => client.presence.select(sheet, spot),
    undo: () => takeStep(household, sheet, false),
    redo: () => takeStep(household, sheet, true),

    edit(changes: Change<R, P>[]): Edited {
      const edits: Edit[] = [];
      const added: string[] = [];
      const errors: string[] = [];
      for (const { row, patch } of changes) {
        const planned = plan(row, patch, client.store.getState().records);
        if ("error" in planned) errors.push(planned.error);
        else if (planned.edit) {
          edits.push(planned.edit);
          if (row.isNew) added.push(planned.id);
        }
      }
      void saveEdits(client, edits);
      return { added, errors };
    },

    remove(rows) {
      void saveEdits(
        client,
        rows.map(({ id }): Edit => ({ op: "delete", kind, id })),
      );
    },
  };
}
