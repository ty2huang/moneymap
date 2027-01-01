import type { Plan } from "@moneymap/client/data/edits";
import type { SheetName } from "@moneymap/client/data/history";
import type { Edit, Kind, Records } from "@moneymap/client/data/model";
import { startFor } from "@moneymap/client/data/startDate";
import { type Household, saveEdits, takeStep } from "../app/household";
import type { Change, Edited, SheetData, SheetRow, SheetSource } from "./types";

export function sheetSettings({ householdSettings }: Records, sheet: SheetName) {
  const own = householdSettings.values().next().value;
  return {
    home: own?.currency ?? "CAD",
    startFrom: startFor(own, sheet),
    suggestBy: own?.categorySuggestion ?? "most-recent",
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
