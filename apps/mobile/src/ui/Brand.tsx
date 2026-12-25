import { StyleSheet, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import { Txt } from "./Txt";
import { colors } from "./theme";

export const Mark = ({ size = 30 }: { size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 32 32">
    <Rect width={32} height={32} rx={8} fill={colors.accent} />
    <G fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M7.5 10.5 13 8.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" />
      <Path d="M13 8.5v13M19 10.5v13" />
    </G>
  </Svg>
);

export const Brand = () => (
  <View style={styles.brand}>
    <Mark />
    <Txt look="heading">MoneyMap</Txt>
  </View>
);

const styles = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
});
