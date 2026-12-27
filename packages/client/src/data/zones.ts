const NAMED: Record<string, string> = {
  "America/Vancouver": "Pacific — Vancouver",
  "America/Whitehorse": "Yukon — Whitehorse",
  "America/Edmonton": "Mountain — Edmonton",
  "America/Regina": "Saskatchewan — Regina",
  "America/Winnipeg": "Central — Winnipeg",
  "America/Toronto": "Eastern — Toronto",
  "America/Halifax": "Atlantic — Halifax",
  "America/St_Johns": "Newfoundland — St. John’s",
  "Pacific/Honolulu": "Hawaii — Honolulu",
  "America/Anchorage": "Alaska — Anchorage",
  "America/Los_Angeles": "Pacific — Los Angeles",
  "America/Phoenix": "Arizona — Phoenix",
  "America/Denver": "Mountain — Denver",
  "America/Chicago": "Central — Chicago",
  "America/New_York": "Eastern — New York",
};

// Those without a name of their own are like "Louisville, Kentucky".
export function zoneText(zone: string): string {
  // Such as Etc/GMT+5, which is 5 hours behind UTC.
  const [, sign, hours] = /^Etc\/GMT([+-])(\d+)$/.exec(zone) ?? [];
  if (hours) return `UTC${sign === "+" ? "−" : "+"}${hours}, without daylight saving`;
  const [area = "", ...place] = zone.replace(/_/g, " ").split("/");
  return NAMED[zone] ?? (place.reverse().join(", ") || area);
}
