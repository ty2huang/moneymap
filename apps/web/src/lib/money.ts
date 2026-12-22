export type Currency = "CAD" | "USD";

const formats = new Map<string, Intl.NumberFormat>();
function formatOf(currency: Currency) {
  let format = formats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("en-CA", { style: "currency", currency });
    formats.set(currency, format);
  }
  return format;
}

export function money(cents: number, currency: Currency, { signed = false } = {}): string {
  const text = formatOf(currency).format(Math.abs(cents) / 100);
  if (cents < 0) return `−${text}`;
  return signed && cents > 0 ? `+${text}` : text;
}

export const currencySymbol = (currency: Currency) => money(0, currency).replace("0.00", "");

export const centsText = (cents: number) => (cents / 100).toFixed(2);

const MOST = 1e13;

export function parseMoney(text: string): { cents: number; signed: boolean } | null {
  const plain = text.replace(/−/g, "-").replace(/[\s,$]|CA(?=\$)|US(?=\$)/g, "");
  const inParens = /^\((.+)\)$/.exec(plain);
  const match = /^([+-]?)(\d+\.?\d*|\.\d+)$/.exec(inParens ? `-${inParens[1]}` : plain);
  if (!match) return null;
  const size = Math.round(Number(`${match[2]}e2`));
  if (size > MOST) return null;
  return { cents: match[1] === "-" && size ? -size : size, signed: Boolean(match[1]) };
}

export function sumText(amounts: { cents: number; currency: Currency }[], home: Currency): string {
  const sums = new Map<Currency, number>([[home, 0]]);
  for (const { cents, currency } of amounts) {
    sums.set(currency, (sums.get(currency) ?? 0) + cents);
  }
  return [...sums]
    .filter(([currency, cents], _, all) => cents || (currency === home && all.every(([, c]) => !c)))
    .map(([currency, cents]) => money(cents, currency))
    .join(" + ");
}
