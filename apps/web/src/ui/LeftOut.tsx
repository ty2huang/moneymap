import type { Currency } from "@moneymap/client/lib/money";
import { Icon } from "./Icon";

interface Props {
  // Those with an amount that couldn't be converted.
  currencies: readonly Currency[];
  // The start of the sentence, in the plural.
  what: string;
  // Where they're missing, if that isn't everywhere.
  from?: string;
}

export function LeftOut({ currencies, what, from }: Props) {
  if (!currencies.length) return null;
  return (
    <p className="callout callout-neutral" role="status">
      <Icon name="info" size={16} />
      <span>
        {what} in {currencies.join(" and ")} are left out{from && ` of ${from}`}, because there’s no
        exchange rate for their day yet. Your home server gets rates from the Bank of Canada when
        it’s online.
      </span>
    </p>
  );
}
