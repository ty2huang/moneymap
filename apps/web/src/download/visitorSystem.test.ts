import { expect, test } from "vitest";
import { visitorSystem } from "./visitorSystem";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15";

const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0";

test.each([
  ["windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0", "Win32", 10],
  ["linux", LINUX, "Linux x86_64", 0],
  ["linux", LINUX, "Linux x86_64", 10],
  ["linux", "Mozilla/5.0 (X11; Linux aarch64; rv:120.0) Firefox/120.0", "Linux aarch64", 0],
  ["android", "Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile", "Linux armv81", 5],
  ["android", "Mozilla/5.0 (Android 15; Mobile; rv:146.0) Firefox/146.0", "Linux armv81", 5],
  ["android", LINUX, "Linux armv81", 5],
  ["iphone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)", "iPhone", 5],
  ["iphone", MAC, "MacIntel", 5],
  ["mac", MAC, "MacIntel", 0],
  [undefined, "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/143.0.0.0", "Linux x86_64", 0],
])("finds %s in %s on %s with %i touch points", (system, userAgent, platform, maxTouchPoints) => {
  expect(visitorSystem({ userAgent, platform, maxTouchPoints })).toBe(system);
});
