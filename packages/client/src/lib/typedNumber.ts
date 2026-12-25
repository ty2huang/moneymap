// The digits of a number that someone typed, with a point for the decimals and nothing between the thousands. Null if
// its commas can't be told apart. Phones set to a language such as French only offer a comma for decimals.
export function plainDigits(typed: string, mostDecimals: number): string | null {
  const text = typed.trim();
  const digits = text.replace(/\s/g, "");
  if (!digits.includes(",")) return digits;
  const hasSpaces = /\d\s\d/.test(text);
  if (!hasSpaces && /^[1-9]\d{0,2}(,\d{3})+(\.\d*|,)?$/.test(digits))
    return digits.replaceAll(",", "");
  const decimals = /^\d*,(\d*)$/.exec(digits)?.[1];
  return decimals !== undefined && decimals.length <= mostDecimals
    ? digits.replace(",", ".")
    : null;
}
