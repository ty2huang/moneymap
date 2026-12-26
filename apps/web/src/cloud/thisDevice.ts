import { DeviceKind } from "@moneymap/contract/cloud";

// Browsers that are made from another one also say that one's name, so the order matters.
const BROWSERS: [name: string, sign: RegExp][] = [
  ["Edge", /Edg(e|A|iOS)?\//],
  ["Opera", /OPR\/|Opera/],
  ["Samsung Internet", /SamsungBrowser\//],
  ["Firefox", /Firefox\/|FxiOS\//],
  ["Chrome", /Chrome\/|CriOS\//],
  ["Safari", /Safari\//],
];
const SYSTEMS: [name: string, sign: RegExp][] = [
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["Android", /Android/],
  ["ChromeOS", /CrOS/],
  ["Windows", /Windows/],
  ["Mac", /Macintosh/],
  ["Linux", /Linux/],
];

const nameIn = (list: [string, RegExp][], text: string) =>
  list.find(([, sign]) => sign.test(text))?.[0];

export interface About {
  name: string;
  kind: DeviceKind;
  // To say "this phone".
  noun: "phone" | "tablet" | "computer";
}

function sizeOf(system: string | undefined, userAgent: string): Omit<About, "name"> {
  // Android's browsers only say "Mobile" on phones.
  const isTablet = system === "iPad" || (system === "Android" && !/Mobile/.test(userAgent));
  if (isTablet) return { kind: DeviceKind.PHONE, noun: "tablet" };
  const isPhone = system === "iPhone" || system === "Android";
  return isPhone
    ? { kind: DeviceKind.PHONE, noun: "phone" }
    : { kind: DeviceKind.COMPUTER, noun: "computer" };
}

export function describeDevice(userAgent: string, touchPoints: number): About {
  const browser = nameIn(BROWSERS, userAgent) ?? "Browser";
  const found = nameIn(SYSTEMS, userAgent);
  // iPads say they're a Mac, which has no touch screen.
  const system = found === "Mac" && touchPoints > 1 ? "iPad" : found;
  return { name: system ? `${browser} on ${system}` : browser, ...sizeOf(system, userAgent) };
}

export const thisDevice = describeDevice(navigator.userAgent, navigator.maxTouchPoints);
