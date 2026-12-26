export const inWords = (list: readonly string[], last: "and" | "or" = "and") =>
  list.length > 1 ? `${list.slice(0, -1).join(", ")} ${last} ${list.at(-1)}` : (list[0] ?? "");

export const firstName = ({ name }: { name: string }) => name.trim().split(/\s+/)[0] ?? name;

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
export const containsAll = (text: string, q: string) => {
  const within = text.toLowerCase();
  return words(q).every((w) => within.includes(w));
};
