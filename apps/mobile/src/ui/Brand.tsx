import { StyleSheet, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import { Txt } from "./Txt";
import { colors } from "./theme";

const Mark = ({ size }: { size: number }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <Rect width={32} height={32} rx={9} fill="#ffffff" />
    <G
      fill="none"
      stroke={colors.accent}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Path d="M7.5 10.5 13 8.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" />
      <Path d="M13 8.5v13M19 10.5v13" />
    </G>
  </Svg>
);

// For on a dark map.
export const Brand = ({ size = 34 }: { size?: number }) => (
  <View style={styles.brand}>
    <Mark size={size} />
    <Txt look="subtitle" color="#ffffff">
      MoneyMap
    </Txt>
  </View>
);

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 12 },
});
