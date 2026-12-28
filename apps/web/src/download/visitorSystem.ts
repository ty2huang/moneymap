import type { System } from "./SystemLogo";

export type VisitorSystem = System | "android";

/** Undefined for iPhones, Macs and anything else that there's no download for. */
export function visitorSystem(userAgent: string): VisitorSystem | undefined {
  if (userAgent.includes("Windows NT")) return "windows";
  // Android calls itself Linux too, but adds X11 only when someone asks for a site's desktop version.
  if (/X11;.*Linux/.test(userAgent)) return "linux";
  if (userAgent.includes("Android")) return "android";
  return undefined;
}
