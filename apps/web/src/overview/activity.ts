import type { ActivityItem } from "../data/reports";
import { startText } from "../data/startDate";
import { zoneText } from "../data/zones";

const NOUNS: Record<string, [one: string, many: string]> = {
  transaction: ["a transaction", "transactions"],
  reimbursement: ["a reimbursement", "reimbursements"],
  transfer: ["a transfer", "transfers"],
  trade: ["a trade", "trades"],
  share_price: ["a share price", "share prices"],
  account: ["an account", "accounts"],
  category: ["a category", "categories"],
  asset: ["an asset", "assets"],
  asset_value: ["an asset’s value", "asset values"],
  room_entry: ["contribution room", "contribution room entries"],
};
const VERBS: Record<string, string> = {
  added: "added",
  deleted: "deleted",
  edited: "changed",
  disabled: "disabled",
  enabled: "enabled",
  hidden: "hid",
  unhidden: "unhid",
  sold: "marked as sold",
};

// What follows the person's name.
export function activityText({ action, recordType, count, name, detail }: ActivityItem): string {
  if (action === "time_zone_set")
    return `set the time zone to ${zoneText(detail, { inSentence: true })}`;
  if (action === "start_date_set") {
    return `set the start date to ${startText(detail === "all" ? null : detail || null)}`;
  }
  if (action === "renamed") return `renamed ${detail} to ${name}`;
  const verb = VERBS[action] ?? "changed";
  if (name && count === 1) return `${verb} ${name}`;
  const [one, many] = NOUNS[recordType] ?? ["something", "things"];
  return `${verb} ${count === 1 ? one : `${count} ${many}`}`;
}
