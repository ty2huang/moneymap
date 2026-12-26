import { expect, test, vi } from "vitest";
import { chooseFrom, chosenHousehold, openHousehold, untilClosed } from "./chosenHousehold";
import { beginSession, endSession } from "./session";

vi.mock("../device/secrets", () => ({ secrets: { get: () => null, set: () => {} } }));
vi.mock("../device/signInMark", () => ({ signInMark: { set: () => {}, remove: () => {} } }));

const chosen = () => chosenHousehold.getState().id;

test("stays in a household when someone is let into the one they had chosen before", () => {
  openHousehold("cottage");
  chooseFrom([{ id: "home" }, { id: "cottage" }]);
  expect(chosen()).toBe("cottage");
  chooseFrom([]);
  expect(chosen()).toBe("cottage");
  chooseFrom([{ id: "home" }]);
  chooseFrom([{ id: "cottage" }, { id: "home" }]);
  expect(chosen()).toBe("home");
});

test("doesn't tell someone about a household that they closed", () => {
  beginSession("token");
  openHousehold("home");
  const inHome = untilClosed();
  expect(inHome()).toBe(true);
  openHousehold("cottage");
  expect(inHome()).toBe(false);
  const inCottage = untilClosed();
  endSession();
  expect(inCottage()).toBe(false);
});
