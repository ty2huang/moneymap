import type { HouseholdClient } from "@moneymap/client/data/client";
import { toast } from "../ui/toast";

// For actions that close the household, because edits that haven't reached its home computer are only in this page.
export function onceSaved(client: HouseholdClient | undefined, what: string, action: () => void) {
  if (client?.store.getState().unsaved) {
    toast(`You can ${what} once your changes are saved.`, "info");
  } else action();
}
