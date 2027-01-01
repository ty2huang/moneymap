import type { HouseholdState } from "../data/client";
import type { CategorySuggestion } from "../data/model";

// The first one whose servers save it.
const PROTOCOL = 6;

export const canChooseSuggestion = ({ protocol }: HouseholdState) => protocol >= PROTOCOL;

export const SUGGESTIONS: Record<CategorySuggestion, string> = {
  "most-recent": "Most recent",
  "most-common": "Most common",
};
