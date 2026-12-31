import type { System } from "./SystemLogo";

/** Undefined for anything that MoneyMap has no download for, and none planned, such as Chromebooks. */
export function visitorSystem({
  userAgent,
  maxTouchPoints,
}: Pick<Navigator, "userAgent" | "maxTouchPoints">): System | undefined {
  if (userAgent.includes("Windows NT")) return "windows";
  // Android calls itself Linux too, but adds X11 only when someone asks for a site's desktop version.
  if (/X11;.*Linux/.test(userAgent)) return "linux";
  if (userAgent.includes("Android")) return "android";
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iphone";
  // iPads call themselves Macs, which have no touch screen.
  if (userAgent.includes("Macintosh")) return maxTouchPoints > 1 ? "iphone" : "mac";
  return undefined;
}
