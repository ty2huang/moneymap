import { expect, test, vi } from "vitest";
import { chooseFrom, chosenHousehold, openHousehold } from "./chosenHousehold";

vi.mock("../device/secrets", () => ({ secrets: { get: () => null, set: () => {} } }));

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
