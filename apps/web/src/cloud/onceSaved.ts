import { hasUnsavedEdits } from "../app/browser";
import { toast } from "../ui/toast";

// For actions that close the household.
export function onceSaved(what: string, action: () => void) {
  if (hasUnsavedEdits()) toast(`You can ${what} once your changes are saved or reviewed.`, "info");
  else action();
}
