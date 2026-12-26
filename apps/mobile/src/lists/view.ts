import type { Period } from "./period";

// What every list with dates can be searched and filtered by. Null is any of them.
export interface ListView {
  q: string;
  period: Period;
  accountId: string | null;
}

export const wholeListView: ListView = { q: "", period: null, accountId: null };
