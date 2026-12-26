import { StyleSheet } from "react-native";

export const colors = {
  background: "#f1f5f3",
  surface: "#ffffff",
  surface2: "#f3f7f5",
  surface3: "#eaf0ee",
  border: "#e3eae7",
  borderStrong: "#d6e0dc",
  track: "#e2eae7",
  text: "#12201d",
  text2: "#42524e",
  text3: "#586864",
  accent: "#0f6b62",
  accentPressed: "#0b5850",
  accentSoft: "#dcefe9",
  // For large areas with white on them, and for text on accentSoft.
  deep: "#0a4a43",
  onDeep: "#d5e8e3",
  // Only on deep, such as for the line that leads to today.
  trail: "#ffc24b",
  danger: "#b42318",
  success: "#067647",
  successSoft: "#e2f5ea",
  warning: "#8f4a00",
  warningSoft: "#fff1d6",
  // Numbers that went down, which isn't wrong.
  down: "#b3401c",
  downSoft: "#fdeae3",
  // Money that went out or is owed, in bars and charts.
  out: "#e58a3c",
  backdrop: "rgba(8, 28, 25, 0.5)",
} as const;

const SERIES: Record<number, string> = {
  1: "#257de0",
  2: "#e8702f",
  3: "#0f8f7b",
  4: "#d99700",
  5: "#d9649a",
  7: "#6a4ce2",
  8: "#cf3f40",
};
export const seriesColor = (series: number) => SERIES[series] ?? colors.text3;

// The name that app.config.ts gives it.
export const FONT = "Figtree";

export const GAP = 16;
// Between a page's parts, which have a title each.
export const PART_GAP = 22;

export const card = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 20, borderCurve: "continuous" },
}).card;
