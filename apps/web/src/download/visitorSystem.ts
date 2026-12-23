import type { System } from "./SystemLogo";

/** Undefined for phones, Macs and anything else that MoneyMap Server doesn't run on. */
export function visitorSystem(userAgent: string): System | undefined {
  if (userAgent.includes("Windows NT")) return "windows";
  // Android calls itself Linux too, but adds X11 only when someone asks for a site's desktop version.
  if (/X11;.*Linux/.test(userAgent)) return "linux";
  return undefined;
}
