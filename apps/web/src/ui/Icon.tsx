import { type IconName, shapesOf } from "@moneymap/client/look/icons";
import { createElement, type SVGAttributes } from "react";

interface Props extends Omit<SVGAttributes<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, className = "", ...rest }: Props) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {shapesOf(name).map(([tag, shape]) =>
        createElement(tag, { key: `${tag} ${JSON.stringify(shape)}`, ...shape }),
      )}
    </svg>
  );
}
