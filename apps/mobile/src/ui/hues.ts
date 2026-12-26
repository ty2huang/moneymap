import type { Category } from "@moneymap/client/data/model";
import { type IconName, iconNamed } from "@moneymap/client/look/icons";

export interface Hue {
  back: string;
  ink: string;
}

const hue = (back: string, ink: string): Hue => ({ back, ink });

export const PLAIN = hue("#eaf0ee", "#42524e");
export const GREEN = hue("#e2f5ea", "#067647");
export const AMBER = hue("#fff1d6", "#8f4a00");
export const BLUE = hue("#e2edfd", "#1b50a6");
export const TEAL = hue("#dcefe9", "#0b5850");
export const PURPLE = hue("#ece6fd", "#5636bd");
export const SLATE = hue("#e6e9ef", "#3c4a63");
const YELLOW = hue("#fbf0c8", "#6f4e00");
const ORANGE = hue("#ffedda", "#944200");
export const RED = hue("#fde6e3", "#a02e1c");
const ROSE = hue("#fde6ec", "#a0224a");
export const PINK = hue("#ffe6f3", "#9c2468");
const VIOLET = hue("#f5e4fa", "#83299a");
const CYAN = hue("#ddf1f9", "#0a5b79");
const BROWN = hue("#efe8df", "#654a26");

// Of the icons that expense categories start with or can be given. The others are plain.
const BY_ICON: Partial<Record<IconName, Hue>> = {
  home: TEAL,
  wrench: SLATE,
  bolt: YELLOW,
  book: YELLOW,
  utensils: ORANGE,
  car: BLUE,
  heart: ROSE,
  smile: PURPLE,
  bag: PINK,
  gem: PINK,
  scissors: BROWN,
  paw: BROWN,
  ticket: VIOLET,
  music: VIOLET,
  plane: CYAN,
  gift: RED,
  leaf: GREEN,
  landmark: SLATE,
  percent: SLATE,
  briefcase: SLATE,
};

// Undefined is something without a category.
export function lookOf(category: Pick<Category, "type" | "icon"> | undefined): {
  icon: IconName;
  hue: Hue;
} {
  if (!category) return { icon: "tag", hue: AMBER };
  const icon = iconNamed(category.icon);
  return { icon, hue: category.type === "income" ? GREEN : (BY_ICON[icon] ?? PLAIN) };
}
