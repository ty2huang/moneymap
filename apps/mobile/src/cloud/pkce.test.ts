import { expect, test } from "vitest";
import { challengeOf, newSecret } from "./pkce";

test("a challenge is the secret's SHA-256 hash, as the cloud expects it", () => {
  // From https://www.rfc-editor.org/rfc/rfc7636#appendix-B
  expect(challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("each secret is another one", () => {
  expect(newSecret()).toMatch(/^[\w-]{43}$/);
  expect(newSecret()).not.toBe(newSecret());
});
