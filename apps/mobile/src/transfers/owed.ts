import type { TransferFields } from "@moneymap/client/transfers/form";

// What an account should get is also what to send, unless that's in another currency. Leaves alone what someone typed.
export function withOwed(
  fields: TransferFields,
  owed: string,
  isExchange: boolean,
): Pick<TransferFields, "sent" | "received"> {
  const { sent, received } = fields;
  const [filled, empty] = isExchange ? [sent, received] : [received, sent];
  if (filled !== owed || empty) return { sent, received };
  return isExchange ? { sent: "", received: owed } : { sent: owed, received: "" };
}
