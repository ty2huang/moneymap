import { type DimensionValue, StyleSheet, View } from "react-native";
import { colors } from "./theme";

interface Props {
  // From 0 to 1. More fills it.
  share: number;
  color?: string;
  back?: string;
  height?: number;
  width?: DimensionValue;
}

// Something beside it has to say the same in words, because screen readers skip it.
export const Bar = (props: Props) => {
  const { share, color = colors.accent, back = colors.track, height = 8, width = "100%" } = props;
  const filled = Math.max(0, Math.min(1, share));
  const shape = { height, borderRadius: height / 2 };
  return (
    <View
      style={[styles.bar, shape, { width, backgroundColor: back }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View style={[shape, { width: `${filled * 100}%`, backgroundColor: color }]} />
    </View>
  );
};

const styles = StyleSheet.create({ bar: { overflow: "hidden" } });
