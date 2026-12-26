import { DeviceKind } from "@moneymap/contract/cloud";
import { expect, test } from "vitest";
import { describeDevice } from "./thisDevice";

const CHROME = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0";
const COMPUTER = { kind: DeviceKind.COMPUTER, noun: "computer" };
const PHONE = { kind: DeviceKind.PHONE, noun: "phone" };
const TABLET = { kind: DeviceKind.PHONE, noun: "tablet" };

test.each([
  [
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36`,
    "Chrome on Windows",
    COMPUTER,
  ],
  [
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 Edg/149.0`,
    "Edge on Windows",
    COMPUTER,
  ],
  [`Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`, "Chrome on Android", PHONE],
  [`Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Safari/537.36`, "Chrome on Android", TABLET],
  [
    "Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0",
    "Firefox on Linux",
    COMPUTER,
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605 Version/26.0 Mobile/1 Safari/604.1",
    "Safari on iPhone",
    PHONE,
  ],
  ["Something else", "Browser", COMPUTER],
])("names the device of %j", (userAgent, name, itsKind) => {
  expect(describeDevice(userAgent, 0)).toEqual({ name, ...itsKind });
});

test("tells an iPad from a Mac", () => {
  const same =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/26.0 Safari/605";
  expect(describeDevice(same, 0)).toEqual({ name: "Safari on Mac", ...COMPUTER });
  expect(describeDevice(same, 5)).toEqual({ name: "Safari on iPad", ...TABLET });
});
