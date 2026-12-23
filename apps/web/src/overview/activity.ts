import type { ActivityItem } from "../data/reports";
import { rangeText } from "../reports/range";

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
  if (action === "time_zone_set") return `set the time zone to ${detail.replace(/_/g, " ")}`;
  if (action === "start_date_set") {
    return `set pages to start with ${rangeText(detail || "all").toLowerCase()}`;
  }
  if (action === "renamed") return `renamed ${detail} to ${name}`;
  const verb = VERBS[action] ?? "changed";
  if (name && count === 1) return `${verb} ${name}`;
  const [one, many] = NOUNS[recordType] ?? ["something", "things"];
  return `${verb} ${count === 1 ? one : `${count} ${many}`}`;
}

export function agoText(at: Date, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}
