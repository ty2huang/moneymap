import { type IconName, type Shape, shapesOf } from "@moneymap/client/look/icons";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { colors } from "./theme";

interface Props {
  name: IconName;
  size?: number;
  color?: string;
}

function draw([tag, shape]: Shape, color: string) {
  const key = `${tag} ${JSON.stringify(shape)}`;
  switch (tag) {
    case "path":
      return <Path key={key} {...shape} />;
    case "rect":
      return <Rect key={key} {...shape} />;
    case "circle": {
      const { fill, ...rest } = shape;
      return (
        <Circle key={key} {...rest} fill={fill === "currentColor" ? color : (fill ?? "none")} />
      );
    }
  }
}

export const Icon = ({ name, size = 20, color = colors.text2 }: Props) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {shapesOf(name).map((shape) => draw(shape, color))}
  </Svg>
);
