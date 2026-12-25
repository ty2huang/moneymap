import { StyleSheet } from "react-native";

// The same as the web app's, in apps/web/src/styles/base.css.
export const colors = {
  background: "#f5f6f8",
  surface: "#ffffff",
  surface2: "#f8f9fb",
  surface3: "#eef0f3",
  border: "#e4e7ec",
  borderStrong: "#d0d5dd",
  text: "#161b22",
  text2: "#4b5563",
  text3: "#6b7480",
  accent: "#0f6b62",
  accentPressed: "#0b5850",
  accentSoft: "#e7f3f1",
  accentBorder: "#b7d3d0",
  danger: "#b42318",
  dangerSoft: "#fef3f2",
  success: "#067647",
  successSoft: "#ecfdf3",
  warning: "#b54708",
  warningSoft: "#fffaeb",
} as const;

const SERIES: Record<number, string> = {
  1: "#257de0",
  2: "#f47230",
  3: "#00b894",
  4: "#f2a600",
  5: "#ee7fac",
  7: "#6a4ce2",
  8: "#ec4647",
};
export const seriesColor = (series: number) => SERIES[series] ?? colors.text3;

export const GAP = 16;

export const card = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    borderCurve: "continuous",
  },
}).card;
