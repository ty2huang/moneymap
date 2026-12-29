import { Error_Code, type Error as ErrorMessage } from "@moneymap/contract/home";
import type { RefusedEdit } from "./client";

const TEXTS: Partial<Record<Error_Code, string>> = {
  [Error_Code.INVALID]: "Something in it isn’t valid.",
  [Error_Code.REQUIRED]: "Something in it is missing.",
  [Error_Code.NOT_FOUND]: "Someone has deleted it, or something it uses.",
  [Error_Code.NOT_ALLOWED]: "You don’t have permission to change this.",
  [Error_Code.CHANGED_SINCE]: "Someone else has changed it since.",
  [Error_Code.DUPLICATE_NAME]: "Something else already has that name.",
  [Error_Code.ACCOUNT_ACTIVE]: "The account has to be disabled first.",
  [Error_Code.ACCOUNT_DISABLED]: "The account is disabled.",
  [Error_Code.READ_ONLY]: "It can’t be changed.",
  [Error_Code.REIMBURSABLE_TOO_HIGH]: "More would be reimbursable than was spent.",
  [Error_Code.ALREADY_LINKED]: "Part of it is linked to a reimbursement. Unlink that first.",
  [Error_Code.LINK_TOO_HIGH]: "More would be linked than there is.",
  [Error_Code.CURRENCY_MISMATCH]: "Its reimbursements are in another currency.",
  [Error_Code.RECEIVED_BEFORE_SENT]: "It would arrive before it was sent.",
  [Error_Code.RECEIVED_TOO_HIGH]: "More would arrive than was sent.",
  [Error_Code.SAME_ACCOUNT]: "It would go from an account to itself.",
  [Error_Code.NOT_INVESTMENT_ACCOUNT]: "Trades need an investment account.",
  [Error_Code.UNAVAILABLE]: "Something it needs on the internet didn’t answer.",
  [Error_Code.INTERNAL]: "The server had a problem.",
};

export const refusalText = (error: ErrorMessage | undefined) =>
  (error && TEXTS[error.code]) ?? "The server couldn’t save it.";

// With allOrNothing, the edits that nothing was wrong with are refused too, without an error.
export function refusedText(refused: readonly RefusedEdit[]): string {
  if (refused[0]?.reason === "offline")
    return "Couldn’t save. Try again when your home server reconnects.";
  if (refused[0]?.reason === "review")
    return "The records changed. Review your unconfirmed changes.";
  const [error] = refused.flatMap(({ errors }) => errors);
  const count = refused.length === 1 ? "A change" : `${refused.length} changes`;
  return `${count} couldn’t be saved. ${refusalText(error)}`;
}
