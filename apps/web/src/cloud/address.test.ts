import { expect, test } from "vitest";
import { pageAtOwnAddress } from "./address";

const OWN = "https://app.example";

test("a page at another address leads to the same page, with an invite's secret", () => {
  expect(pageAtOwnAddress("https://former.example/join?from=mail#secret", OWN)).toBe(
    "https://app.example/join?from=mail#secret",
  );
  expect(pageAtOwnAddress("http://app.example/", OWN)).toBe("https://app.example/");
});

test("a page at the app's own address stays", () => {
  expect(pageAtOwnAddress("https://app.example/join#secret", OWN)).toBeUndefined();
});

test("a build without an address works anywhere", () => {
  expect(pageAtOwnAddress("https://former.example/")).toBeUndefined();
  expect(pageAtOwnAddress("https://former.example/", "")).toBeUndefined();
});
