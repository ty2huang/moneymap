import { type ReactNode, useState } from "react";
import { Button, Tooltip, TooltipTrigger } from "react-aria-components";
import { Icon } from "./Icon";

interface TipProps {
  label: string;
  className?: string;
  iconSize?: number;
  children: ReactNode;
}

export const Tip = ({ label, className = "icon-btn", iconSize = 18, children }: TipProps) => (
  <WithTip className={className} label={label} tip={children}>
    <Icon name="help" size={iconSize} />
  </WithTip>
);

// Text that says more in a tooltip.
export const Tipped = ({ tip, children }: { tip: ReactNode; children: ReactNode }) => (
  <WithTip className="tipped" tip={tip}>
    {children}
  </WithTip>
);

interface WithTipProps {
  className: string;
  label?: string;
  tip: ReactNode;
  children: ReactNode;
}

export function WithTip({ className, label, tip, children }: WithTipProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <TooltipTrigger delay={150} closeDelay={0} isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button
        className={className}
        {...(label && { "aria-label": label })}
        // React Aria's tooltips don't open by touch on their own.
        onPress={(e) => e.pointerType === "touch" && setIsOpen(true)}
      >
        {children}
      </Button>
      <Tooltip className="tooltip is-wide is-on" offset={8}>
        {tip}
      </Tooltip>
    </TooltipTrigger>
  );
}
