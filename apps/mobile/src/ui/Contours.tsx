import { type Hill, ringsOf } from "@moneymap/client/look/contours";
import { StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

interface Props {
  width: number;
  height: number;
  hills: readonly Hill[];
}

// Fills what it's in, cropped to its shape, like a map behind it.
export const Contours = ({ width, height, hills }: Props) => (
  <Svg
    style={StyleSheet.absoluteFill}
    width="100%"
    height="100%"
    viewBox={`0 0 ${width} ${height}`}
    preserveAspectRatio="xMidYMid slice"
    pointerEvents="none"
  >
    {hills.flatMap(ringsOf).map((path) => (
      <Path key={path} d={path} fill="none" stroke="rgba(255, 255, 255, 0.13)" strokeWidth={1.2} />
    ))}
  </Svg>
);
