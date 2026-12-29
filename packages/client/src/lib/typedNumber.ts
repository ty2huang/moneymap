// Without a decimal point, “1,125” could mean either 1125 or 1.125.
export function plainDigits(typed: string): string | null {
  if (typed.includes(",")) {
    const grouped = typed.trim();
    return /^[1-9]\d{0,2}(,\d{3})+\.\d*$/.test(grouped) ? grouped.replaceAll(",", "") : null;
  }
  const digits = typed.replace(/\s/g, "");
  return /^(\d+(\.\d*)?|\.\d+)$/.test(digits) ? digits : null;
}

export const numberError = (text: string, fallback: string) =>
  text.includes(",") && !text.includes(".")
    ? "Use a period for decimals and omit thousands separators."
    : fallback;
