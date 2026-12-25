import { expect, test } from "vitest";
import { shareText } from "./summary";

test.each([
  [19, 100, "19%"],
  [1, 1000, "<1%"],
  [23, 40, "58%"],
  [0, 100, "0%"],
  [-25, 1000, "-3%"],
  [-1, 1000, "0%"],
  [5, 0, "—"],
])("%i of %i is %s", (value, total, text) => expect(shareText(value, total)).toBe(text));
