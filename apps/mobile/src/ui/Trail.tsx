import { Circle, Path } from "react-native-svg";
import { colors } from "./theme";

interface TrailProps {
  d: string;
  color?: string;
  width?: number;
}

// A dotted line, like a path on a map.
export const Trail = ({ d, color = colors.trail, width = 3.5 }: TrailProps) => (
  <Path
    d={d}
    fill="none"
    stroke={color}
    strokeWidth={width}
    strokeLinecap="round"
    strokeLinejoin="round"
    // Round ends make dots of dashes without a length.
    strokeDasharray={[0.1, width * 2.4]}
  />
);

interface PlaceProps {
  x: number;
  y: number;
  size?: number;
}

export const Place = ({ x, y, size = 6 }: PlaceProps) => (
  <>
    <Circle cx={x} cy={y} r={size * 2} fill={colors.trail} fillOpacity={0.28} />
    <Circle cx={x} cy={y} r={size} fill={colors.trail} stroke={colors.deep} strokeWidth={2} />
  </>
);
