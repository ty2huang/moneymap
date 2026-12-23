type Point = [x: number, y: number];

function smoothClosed(points: Point[]): string {
  const at = (i: number) => points[(i + points.length) % points.length] as Point;
  const text = (...numbers: number[]) => numbers.map((n) => n.toFixed(1)).join(" ");
  const curves = points.map((_, i) => {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return `C${text(
      from[0] + (to[0] - before[0]) / 6,
      from[1] + (to[1] - before[1]) / 6,
      to[0] - (after[0] - from[0]) / 6,
      to[1] - (after[1] - from[1]) / 6,
      ...to,
    )}`;
  });
  return `M${text(...at(0))} ${curves.join(" ")}Z`;
}

export interface Hill {
  x: number;
  y: number;
  rings: number;
  innermost: number;
  gap: number;
  seed: number;
}

// The rings share one shape, so that they never cross, like on a real map.
function ringsOf({ x, y, rings, innermost, gap, seed }: Hill): string[] {
  return Array.from({ length: rings }, (_, ring) => {
    const radius = innermost + ring * gap;
    const points = Array.from({ length: 18 }, (_, i): Point => {
      const angle = (i / 18) * Math.PI * 2;
      const wobble =
        0.1 * Math.sin(angle * 3 + seed) +
        0.06 * Math.sin(angle * 5 - seed * 1.7) +
        0.015 * Math.sin(angle * 4 + ring * 0.6);
      return [
        x + Math.cos(angle) * radius * 1.2 * (1 + wobble),
        y + Math.sin(angle) * radius * (1 + wobble),
      ];
    });
    return smoothClosed(points);
  });
}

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
