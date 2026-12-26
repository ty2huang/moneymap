export const percent = (ratio: number, digits = 1) =>
  ratio.toLocaleString("en-CA", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
