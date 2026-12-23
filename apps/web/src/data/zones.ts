type Zone = [id: string, name: string, city: string];

// From west to east.
const NAMED: Record<string, Zone[]> = {
  Canada: [
    ["America/Vancouver", "Pacific", "Vancouver"],
    ["America/Whitehorse", "Yukon", "Whitehorse"],
    ["America/Edmonton", "Mountain", "Edmonton"],
    ["America/Regina", "Saskatchewan", "Regina"],
    ["America/Winnipeg", "Central", "Winnipeg"],
    ["America/Toronto", "Eastern", "Toronto"],
    ["America/Halifax", "Atlantic", "Halifax"],
    ["America/St_Johns", "Newfoundland", "St. John’s"],
  ],
  "United States": [
    ["Pacific/Honolulu", "Hawaii", "Honolulu"],
    ["America/Anchorage", "Alaska", "Anchorage"],
    ["America/Los_Angeles", "Pacific", "Los Angeles"],
    ["America/Phoenix", "Arizona", "Phoenix"],
    ["America/Denver", "Mountain", "Denver"],
    ["America/Chicago", "Central", "Chicago"],
    ["America/New_York", "Eastern", "New York"],
  ],
};
export const COUNTRIES = Object.keys(NAMED);
const OTHER = "Other";
const REGIONS: Record<string, string> = {
  America: "Rest of the Americas",
  Atlantic: "Atlantic Ocean",
  Indian: "Indian Ocean",
  Pacific: "Pacific Ocean",
};
const named = new Map(
  Object.entries(NAMED).flatMap(([country, zones]) =>
    zones.map(([id, name, city]) => [id, { country, name, city }] as const),
  ),
);

export function regionOf(zone: string): string {
  const country = named.get(zone)?.country;
  if (country) return country;
  const [area = "", place] = zone.split("/");
  return !place || area === "Etc" ? OTHER : (REGIONS[area] ?? area);
}

// Such as "Eastern — Toronto" or, in a sentence, "Eastern (Toronto)". Those without a name of their
// own are like "Louisville, Kentucky".
export function zoneText(zone: string, { inSentence = false } = {}): string {
  const own = named.get(zone);
  if (own) return inSentence ? `${own.name} (${own.city})` : `${own.name} — ${own.city}`;
  const [area = "", ...place] = zone.replace(/_/g, " ").split("/");
  return place.reverse().join(", ") || area;
}

// The countries come first and "Other" comes last. `current` is in there even if the browser
// doesn't know it.
export function zonesByRegion(current: string): Map<string, string[]> {
  const regions = new Map(
    Object.entries(NAMED).map(([country, zones]) => [country, zones.map(([id]) => id)]),
  );
  const others = [...new Set([...Intl.supportedValuesOf("timeZone"), current])]
    .filter((zone) => zone && !named.has(zone))
    .sort((a, b) => zoneText(a).localeCompare(zoneText(b)));
  const names = [...new Set(others.map(regionOf))].sort(
    (a, b) => Number(a === OTHER) - Number(b === OTHER) || a.localeCompare(b),
  );
  for (const name of names) {
    regions.set(
      name,
      others.filter((zone) => regionOf(zone) === name),
    );
  }
  return regions;
}
