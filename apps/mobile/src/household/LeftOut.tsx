import type { Currency } from "@moneymap/client/lib/money";
import { Notice } from "../ui/Notice";

interface Props {
  // Those with an amount that couldn't be converted.
  currencies: readonly Currency[];
  // The start of the sentence, in the plural.
  what: string;
  // Where they're missing, if that isn't everywhere.
  from?: string;
}

export const LeftOut = ({ currencies, what, from }: Props) =>
  currencies.length > 0 && (
    <Notice
      text={`${what} in ${currencies.join(" and ")} are left out${from ? ` of ${from}` : ""}, because there’s no exchange rate for their day yet. Your home server gets rates from the Bank of Canada when it’s online.`}
    />
  );
