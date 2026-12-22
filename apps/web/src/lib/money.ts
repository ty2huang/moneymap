/* Money is whole cents everywhere in the app, as in the contract. */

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

/** "$1,234.50", "−US$20.00". signed: shows a + too. */
export function money(cents: number, currency: Currency, { signed = false } = {}): string {
  const text = formatOf(currency).format(Math.abs(cents) / 100);
  if (cents < 0) return `−${text}`;
  return signed && cents > 0 ? `+${text}` : text;
}

/** "$" or "US$" */
export const currencySymbol = (currency: Currency) => money(0, currency).replace("0.00", "");

/** 123450 → "1234.50" */
export const centsText = (cents: number) => (cents / 100).toFixed(2);

/* Past this, sums could stop being exact. */
const MOST = 1e13;

/** Reads $1,234.50, -45, −45, (45) and +45. signed: whether it had a sign. */
export function parseMoney(text: string): { cents: number; signed: boolean } | null {
  const plain = text.replace(/−/g, "-").replace(/[\s,$]|CA(?=\$)|US(?=\$)/g, "");
  const inParens = /^\((.+)\)$/.exec(plain);
  const match = /^([+-]?)(\d+\.?\d*|\.\d+)$/.exec(inParens ? `-${inParens[1]}` : plain);
  if (!match) return null;
  const size = Math.round(
    Number(`${match[2]}e2`),
  ); /* not × 100, which would turn 1.005 into 100.49999 */
  if (size > MOST) return null;
  return { cents: match[1] === "-" && size ? -size : size, signed: Boolean(match[1]) };
}
