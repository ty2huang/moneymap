import { timestampDate } from "@bufbuild/protobuf/wkt";
import type { Device, DeviceApproval, Household } from "@moneymap/contract/cloud";
import { AccessRefused } from "../data/client";
import type { Recovered } from "../data/oneOff";
import { ago, daysSince, dayText, todayISO } from "../lib/dates";
import { firstName, inWords } from "../lib/words";

export const signedInText = ({ askedAt }: DeviceApproval) =>
  `Signed in ${askedAt ? ago(timestampDate(askedAt)) : "just now"}`;

function usedText({ lastUsedAt }: Device, isThis: boolean): string {
  const day = isThis || !lastUsedAt ? todayISO() : todayISO(timestampDate(lastUsedAt));
  const text = dayText(day);
  return `Used ${daysSince(day) < 2 ? text.toLowerCase() : text}`;
}

// Such as "Chrome on Windows · Used today". A device that has its first name has that above this already.
export function aboutDevice(device: Device, isThis: boolean): string {
  const { name, originalName } = device;
  const used = usedText(device, isThis);
  return originalName === name ? used : `${originalName} · ${used}`;
}

export const APPROVE_PROBLEMS = {
  "wrong-code": "That’s not the code it shows. Check it and try again.",
  "no-answer": "The new device didn’t answer. Open MoneyMap on it, then try again.",
} as const;

// How someone gets back in to a household that doesn't know their device. Links open in the browser, so the phone app has
// people paste them.
export function wayIn({ otherOwners }: Household, how: "open" | "paste"): string {
  if (!otherOwners.length) return "You’re the only owner";
  const names = otherOwners.map((name) => firstName({ name }));
  return `Ask ${inWords(names, "or")} for a new invite link, then ${how} it here`;
}

// What it costs to give up the identity that these households let in, to add to what's gained by it.
export const givesUp = (households: string[]) =>
  households.length ? ` You’d then have to get back in to ${inWords(households)}.` : "";

// After "It's not me".
export const approvedElsewhereText = (name: string) =>
  `${name} was just approved on another of your devices. If it isn’t yours, remove it in Your devices.`;

// About someone else who signed in as the person, and which households let them in.
export const someoneElseText = (households: string[]) =>
  households.length
    ? `They can see the records of ${inWords(households)} until you’re let back in there. They may know your Google password, so change it first.`
    : "They didn’t get in, and can’t see any records. They may know your Google password, so change it.";

export const RECOVERY_CODE_LENGTH = 6;

export const RECOVERY_PROBLEMS: Record<Exclude<Recovered, "recovered">, string> = {
  "wrong-code": "That’s not the code it shows. Check it, or use the new one if it changed.",
  "no-code": "It isn’t showing a code. Choose “Let an owner back in” on it first.",
  refused: "It didn’t accept this device. Go back, then try again.",
  moving:
    "The household is moving to another computer. Try again there once that’s done, or here if it isn’t in 10 minutes.",
};

export function whyNoRecovery(error: Error): string {
  if (!(error instanceof AccessRefused)) {
    return "Couldn’t reach the computer. Check that it’s on, and that MoneyMap Server is running on it.";
  }
  return error.refusal === "server-too-old"
    ? "MoneyMap Server needs an update on that computer first."
    : RECOVERY_PROBLEMS.refused;
}
