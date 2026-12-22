/* A button that explains something, on hover or keyboard focus. */
import type { ReactNode } from "react";
import { Button, Tooltip, TooltipTrigger } from "react-aria-components";
import { Icon } from "./Icon";

interface Props {
  label: string;
  className?: string;
  iconSize?: number;
  children: ReactNode;
}

export function Tip({ label, className = "icon-btn", iconSize = 18, children }: Props) {
  return (
    <TooltipTrigger delay={150} closeDelay={0}>
      <Button className={className} aria-label={label}>
        <Icon name="help" size={iconSize} />
      </Button>
      <Tooltip className="tooltip is-wide is-on" offset={8}>
        {children}
      </Tooltip>
    </TooltipTrigger>
  );
}
