import { plainDigits } from "./typedNumber";

export type Currency = "CAD" | "USD";

const formats = new Map<string, Intl.NumberFormat>();
function formatOf(currency: Currency, whole: boolean) {
  const key = `${currency} ${whole}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency,
      ...(whole && { maximumFractionDigits: 0 }),
    });
    formats.set(key, format);
  }
  return format;
}

export function money(
  cents: number,
  currency: Currency,
  { signed = false, whole = false } = {},
): string {
  // Rounded first, because $0 has no sign.
  const size = whole ? Math.round(Math.abs(cents) / 100) : Math.abs(cents) / 100;
  const text = formatOf(currency, whole).format(size);
  if (!size) return text;
  if (cents < 0) return `−${text}`;
  return signed ? `+${text}` : text;
}

export const wholeChange = (cents: number, currency: Currency) =>
  money(cents, currency, { whole: true, signed: true });

const SIZES = [
  { size: 1e3, letter: "K" },
  { size: 1e6, letter: "M" },
  { size: 1e9, letter: "B" },
];

const compactFormats = new Map<string, Intl.NumberFormat>();

// Such as "$1.25M". The steps of a chart can be close together, so by default this has enough
// digits to tell them apart. Not with Intl's compact notation, because Hermes leaves that out for currencies.
export function compactMoney(cents: number, currency: Currency, mostDigits = 5): string {
  const key = `${currency} ${mostDigits}`;
  let format = compactFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: mostDigits,
    });
    compactFormats.set(key, format);
  }
  const amount = Math.abs(cents) / 100;
  const rounded = (x: number) => Number(x.toFixed(mostDigits));
  let [shown, letter] = [amount, ""];
  for (const next of SIZES) {
    // $999,999.99 can round to $1,000K, which is $1M.
    if (rounded(shown) < 1000) break;
    [shown, letter] = [amount / next.size, next.letter];
  }
  return `${cents < 0 ? "−" : ""}${format.format(shown)}${letter}`;
}

export const currencySymbol = (currency: Currency) => money(0, currency).replace("0.00", "");

export const centsText = (cents: number) => (cents / 100).toFixed(2);

// Past this, sums of cents could stop being exact.
const MOST = 1e13;

export function parseMoney(text: string): { cents: number; signed: boolean } | null {
  const plain = text
    .replace(/−/g, "-")
    .replace(/\$|CA(?=\$)|US(?=\$)/g, "")
    .trim();
  const inParens = /^\((.+)\)$/.exec(plain);
  const [, sign = "", size = ""] = /^([+-]?)(.*)$/.exec(inParens ? `-${inParens[1]}` : plain) ?? [];
  const digits = plainDigits(size, 2);
  if (!digits || !/^(\d+\.?\d*|\.\d+)$/.test(digits)) return null;
  // Not × 100, which would turn 1.005 into 100.49999.
  const cents = Math.round(Number(`${digits}e2`));
  if (cents > MOST) return null;
  return { cents: sign === "-" && cents ? -cents : cents, signed: Boolean(sign) };
}

// Each currency is added up on its own.
export function sumTexts(
  amounts: { cents: number; currency: Currency }[],
  home: Currency,
): string[] {
  const sums = new Map<Currency, number>([[home, 0]]);
  for (const { cents, currency } of amounts) {
    sums.set(currency, (sums.get(currency) ?? 0) + cents);
  }
  return [...sums]
    .filter(([currency, cents], _, all) => cents || (currency === home && all.every(([, c]) => !c)))
    .map(([currency, cents], i) => {
      if (i === 0) return money(cents, currency);
      return `${cents < 0 ? "−" : "+"} ${money(Math.abs(cents), currency)}`;
    });
}

// A sum over a list, such as "Income", before it's added up.
export interface Total {
  label: string;
  amounts: { cents: number; currency: Currency }[];
}

export const sumText = (...sum: Parameters<typeof sumTexts>) => sumTexts(...sum).join(" ");

export interface AmountInHome {
  cents: number;
  currency: Currency;
  // In the household's currency. Null without an exchange rate.
  inHome: number | null;
}

// In the household's currency or, without the exchange rates for that, in each currency.
export function totalText(amounts: readonly AmountInHome[], home: Currency): string {
  let sum = 0;
  for (const { inHome } of amounts) {
    if (inHome === null) return sumText([...amounts], home);
    sum += inHome;
  }
  return money(sum, home);
}
