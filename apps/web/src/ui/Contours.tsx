import { type Hill, ringsOf } from "@moneymap/client/look/contours";

interface Props {
  width: number;
  height: number;
  hills: Hill[];
}

// Fills the nearest positioned element, cropped to its shape.
export const Contours = ({ width, height, hills }: Props) => (
  <svg
    className="contours"
    viewBox={`0 0 ${width} ${height}`}
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
  >
    {hills.flatMap(ringsOf).map((path) => (
      <path key={path} d={path} />
    ))}
  </svg>
);
