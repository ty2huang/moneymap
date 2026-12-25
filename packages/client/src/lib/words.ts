export const inWords = (list: readonly string[]) =>
  list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : (list[0] ?? "");

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
export const containsAll = (text: string, q: string) => {
  const within = text.toLowerCase();
  return words(q).every((w) => within.includes(w));
};
