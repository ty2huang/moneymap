import type { ReactNode } from "react";

interface Props {
  className?: string;
  children: ReactNode;
}

// For lists without bullets.
export const PlainList = ({ className, children }: Props) => (
  // biome-ignore lint/a11y/noRedundantRoles: without it, Safari doesn't treat a list without bullets as one, see https://developer.mozilla.org/en-US/docs/Web/CSS/list-style#accessibility
  <ul role="list" className={className}>
    {children}
  </ul>
);
