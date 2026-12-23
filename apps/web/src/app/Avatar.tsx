import type { CSSProperties } from "react";
import type { Member } from "../data/model";

const COLORS = [
  "#0f766e",
  "#7c3aed",
  "#c2410c",
  "#1d4ed8",
  "#be185d",
  "#4d7c0f",
  "#a16207",
  "#0369a1",
];

// Always the same one for the same text.
export function pickColor(colors: readonly string[], text: string) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length];
}

export const colorOf = ({ userId }: Member) => pickColor(COLORS, userId);

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  const last = words.length > 1 ? words.at(-1) : "";
  return `${words[0]?.charAt(0)}${last?.charAt(0)}`.toUpperCase();
}

export function Avatar({ person, size = 32 }: { person: Member; size?: number }) {
  const style = {
    "--av": colorOf(person),
    width: size,
    height: size,
    fontSize: Math.round(size * 0.38),
  } as CSSProperties;
  return (
    <span className="avatar" style={style} aria-hidden="true">
      {initials(person.name)}
    </span>
  );
}
