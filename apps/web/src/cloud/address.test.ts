import { expect, test } from "vitest";
import { pageAtOwnAddress } from "./address";

const OWN = "https://app.example";

test("a page at another address leads to the same page, with an invite's secret", () => {
  for (const hash of ["#secret", ""]) {
    expect(pageAtOwnAddress(`https://former.example/join?from=mail${hash}`, "secret", OWN)).toBe(
      "https://app.example/join?from=mail#secret",
    );
  }
  expect(pageAtOwnAddress("https://former.example/join#cut-off", "", OWN)).toBe(
    "https://app.example/join#cut-off",
  );
  expect(pageAtOwnAddress("https://former.example//elsewhere.example", null, OWN)).toBe(
    "https://app.example//elsewhere.example",
  );
  expect(pageAtOwnAddress("http://app.example/", null, OWN)).toBe("https://app.example/");
});

test("a page at the app's own address stays", () => {
  expect(pageAtOwnAddress("https://app.example/join#secret", "secret", OWN)).toBeUndefined();
});

test("a build without an address works anywhere", () => {
  expect(pageAtOwnAddress("https://former.example/", null)).toBeUndefined();
  expect(pageAtOwnAddress("https://former.example/", null, "")).toBeUndefined();
});
