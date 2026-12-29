import { expect, test } from "vitest";
import {
  E8,
  e8Text,
  parseE8,
  priceFor,
  priceText,
  roundedPrice,
  sharesText,
  worth,
} from "./shares";

test("reads shares and prices exactly", () => {
  expect(parseE8("0.1")).toEqual({ size: 10_000_000, isNegative: false });
  expect(parseE8("$1,234.56789012")).toEqual({ size: 123_456_789_012, isNegative: false });
  expect(parseE8("1.125")).toEqual({ size: 112_500_000, isNegative: false });
  expect(parseE8("1,125.00")).toEqual({ size: 1125 * E8, isNegative: false });
  expect(parseE8("−3")).toEqual({ size: 3 * E8, isNegative: true });
  expect(parseE8("-0")).toEqual({ size: 0, isNegative: false });
  for (const text of ["", "abc", "1.2.3", "99999999999"]) expect(parseE8(text)).toBeNull();
});

test.each(["1,125", "1,1250", "0,125", "1,25", "−1,125", "$1,125", "1,234,567", "1.125,00"])(
  "rejects %s as a share count or price",
  (text) => expect(parseE8(text)).toBeNull(),
);

test("writes them without extra zeros", () => {
  expect(sharesText(1_234_5000_0000)).toBe("1,234.5");
  expect(sharesText(-E8)).toBe("−1");
  expect(priceText(35_62500000, "USD")).toBe("US$35.625");
  expect(priceText(36 * E8, "CAD")).toBe("$36.00");
  expect(e8Text(1)).toBe("0.00000001");
});

test("multiplies without losing cents", () => {
  expect(worth(3 * E8, 33_500_000)).toBe(101);
  expect(worth(-3 * E8, 33_500_000)).toBe(-101);
  expect(worth(90_000_000 * E8, 101_000_000)).toBe(9_090_000_000);
  expect(priceFor(1000, 3 * E8)).toBe(333_333_333);
  expect(roundedPrice(31_89544554)).toBe(31_90000000);
  expect(roundedPrice(1254554)).toBe(1250000);
});
