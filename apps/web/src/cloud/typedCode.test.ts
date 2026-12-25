import { expect, test } from "vitest";
import { editCode } from "./typedCode";

// "|" is the caret. In the code before, it's at the end unless "[" says where the selection started.
const edit = (selected: string, after: string, isWrong = false) => {
  const before = selected.replace("[", "");
  const from = selected.includes("[") ? selected.indexOf("[") : before.length;
  const caret = after.indexOf("|");
  const text = after.replace("|", "");
  const next = editCode({ before, from, text, caret, length: 6, isWrong });
  return `${next.code.slice(0, next.caret)}|${next.code.slice(next.caret)}`;
};

test.each([
  ["typing at the end adds", "AB", "ABc|", "ABC|"],
  ["what isn’t part of a code is left out", "AB", "AB-|", "AB|"],
  ["a whole code can be pasted", "", "abc-234|", "ABC234|"],
  ["typing on a box replaces it", "A[BC234", "AQ|BC234", "AQ|C234"],
  ["typing the same character again moves on", "A[ABC", "AA|ABC", "AA|BC"],
  ["typing over a selection replaces it", "AB[C234", "ABQ|34", "ABQ|34"],
  ["the first character of a new code can be the same", "[ABC234", "A|", "A|"],
  ["deleting takes one out", "ABC[234", "AB|234", "AB|234"],
  ["another character doesn’t fit", "ABC234", "ABC2349|", "ABC234|"],
  ["a code pasted after a full one replaces it", "ABC234", "ABC234XYZ789|", "XYZ789|"],
  ["a code pasted before a full one replaces it", "[ABC234", "XYZ789|ABC234", "XYZ789|"],
  [
    "a code pasted on a box can start with the same character",
    "A[BC234",
    "AB98765|C234",
    "B98765|",
  ],
  ["a code filled in by the browser replaces a full one", "ABC234", "XYZ789|", "XYZ789|"],
])("%s", (_, before, after, next) => {
  expect(edit(before, after)).toBe(next);
});

test("typing after a wrong code starts a new one", () => {
  expect(edit("ABC234", "ABC234X|", true)).toBe("X|");
});
