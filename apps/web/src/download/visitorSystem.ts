import type { System } from "./SystemLogo";

// Browsers say this on every Android device, also when they show the desktop version of sites and call themselves
// Linux in the user agent, as Chrome does on larger tablets unless told otherwise. No computer says it.
// https://developer.chrome.com/blog/desktop-mode, https://www.chromium.org/updates/ua-reduction
const ANDROID_PLATFORM = "Linux armv81";

/** Undefined for anything that MoneyMap has no download for, and none planned, such as Chromebooks. */
export function visitorSystem({
  userAgent,
  platform,
  maxTouchPoints,
}: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">): System | undefined {
  if (userAgent.includes("Windows NT")) return "windows";
  if (userAgent.includes("Android") || platform === ANDROID_PLATFORM) return "android";
  if (/X11;.*Linux/.test(userAgent)) return "linux";
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iphone";
  // iPads call themselves Macs, which have no touch screen.
  if (userAgent.includes("Macintosh")) return maxTouchPoints > 1 ? "iphone" : "mac";
  return undefined;
}
