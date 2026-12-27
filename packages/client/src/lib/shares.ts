import type { Currency } from "./money";
import { plainDigits } from "./typedNumber";

// Shares and prices are whole numbers of hundred-millionths, as on the server.
export const E8 = 100_000_000;
const PLACES = 8;
// The server refuses more, because it keeps these below 2^53.
const MOST = 9e15;

// Null if it isn't a number that the server takes.
export function parseE8(text: string): { size: number; isNegative: boolean } | null {
  const plain = text
    .replace(/−/g, "-")
    .replace(/\$|CA(?=\$)|US(?=\$)/g, "")
    .trim();
  const [, sign = "", rest = ""] = /^([+-]?)(.*)$/.exec(plain) ?? [];
  const digits = plainDigits(rest, PLACES);
  if (!digits || !/^(\d+\.?\d*|\.\d+)$/.test(digits)) return null;
  const size = Math.round(Number(`${digits}e${PLACES}`));
  return size > MOST ? null : { size, isNegative: sign === "-" && size > 0 };
}

function decimals(size: number, least: number): string {
  const text = String(size).padStart(PLACES + 1, "0");
  const fraction = text.slice(-PLACES).replace(/0+$/, "").padEnd(least, "0");
  return fraction ? `${text.slice(0, -PLACES)}.${fraction}` : text.slice(0, -PLACES);
}

export const e8Text = (n: number, least = 0) =>
  `${n < 0 ? "-" : ""}${decimals(Math.abs(n), least)}`;

const grouped = (text: string) => text.replace(/^\d+/, (n) => n.replace(/\B(?=(\d{3})+$)/g, ","));

export const sharesText = (n: number) => `${n < 0 ? "−" : ""}${grouped(decimals(Math.abs(n), 0))}`;

export const priceText = (n: number, currency: Currency) =>
  `${currency === "USD" ? "US$" : "$"}${grouped(decimals(Math.abs(n), 2))}`;

// Cents, rounded the way the server does: halves away from zero.
export function worth(shares: number, price: number): number {
  const over = 10n ** 14n;
  const product = BigInt(Math.abs(shares)) * BigInt(price);
  const cents = Number((product + over / 2n) / over);
  return shares < 0 ? -cents : cents;
}

// The price of one share, given what some of them cost.
export const priceFor = (cents: number, shares: number) =>
  Number((BigInt(cents) * 10n ** 14n + BigInt(shares) / 2n) / BigInt(shares));

// Averages and downloaded prices rarely come out even. Cents are enough, except for shares worth less than a dollar.
export function roundedPrice(price: number): number {
  const step = price < 1_00000000 ? 10_000 : 1_000_000;
  return Math.round(price / step) * step;
}
