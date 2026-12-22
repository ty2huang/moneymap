/*
 * Why the server wouldn't save something. The app checks the same rules first (transactions/rules.ts) and can say more, so
 * these are for when someone else's change got in the way.
 */
import { Error_Code, type Error as ErrorMessage } from "@moneymap/contract/home";

const TEXTS: Partial<Record<Error_Code, string>> = {
  [Error_Code.INVALID]: "Something in it isn’t valid.",
  [Error_Code.REQUIRED]: "Something in it is missing.",
  [Error_Code.NOT_FOUND]: "Someone has deleted it, or something it uses.",
  [Error_Code.NOT_ALLOWED]: "You don’t have permission to change this.",
  [Error_Code.CHANGED_SINCE]: "Someone else has changed it since.",
  [Error_Code.READ_ONLY]: "It can’t be changed.",
  [Error_Code.REIMBURSABLE_TOO_HIGH]: "More would be reimbursable than was spent.",
  [Error_Code.ALREADY_LINKED]: "Part of it is linked to a reimbursement. Unlink that first.",
  [Error_Code.LINK_TOO_HIGH]: "More would be linked than there is.",
  [Error_Code.CURRENCY_MISMATCH]: "Its reimbursements are in another currency.",
  [Error_Code.INTERNAL]: "The server had a problem.",
};

export const refusalText = (error: ErrorMessage | undefined) =>
  (error && TEXTS[error.code]) ?? "The server couldn’t save it.";
