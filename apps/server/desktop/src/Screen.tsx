import type { IconName } from "@moneymap/client/look/icons";
import { Icon } from "@moneymap/web/ui/Icon";
import type { ReactNode } from "react";

export type ScreenName = "backups" | "owner-recovery" | "recovery-key" | "security-code" | "update";

// As a ref, it moves the focus once when the element appears. The element that had it is gone by then.
export const takeFocus = (element: HTMLElement | null) => element?.focus();

interface ScreenProps {
  title: string;
  onBack: () => void;
  children: ReactNode;
}

export const Screen = ({ title, onBack, children }: ScreenProps) => (
  <section className="screen" aria-labelledby="screen-title">
    <header>
      <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
        <Icon name="chevronLeft" size={20} />
      </button>
      <h1 id="screen-title" tabIndex={-1} ref={takeFocus}>
        {title}
      </h1>
    </header>
    {children}
  </section>
);

interface RowProps {
  icon: IconName;
  title: string;
  tone?: "warning" | "danger" | undefined;
  // The person just came back from the row's screen.
  isFocused?: boolean;
  onOpen?: (() => void) | undefined;
  children: ReactNode;
}

export function Row({ icon, title, tone, isFocused, onOpen, children }: RowProps) {
  const content = (
    <>
      <Icon name={icon} size={20} />
      <span className="row-text">
        <b>{title}</b>
        <span>{children}</span>
      </span>
      {tone && <span className="row-dot" />}
    </>
  );
  const className = `row ${tone ? `is-${tone}` : ""}`;
  const ref = isFocused ? takeFocus : undefined;
  if (!onOpen) {
    return (
      <div className={className} tabIndex={isFocused ? -1 : undefined} ref={ref}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" className={className} ref={ref} onClick={onOpen}>
      {content}
      <Icon name="chevronRight" size={16} />
    </button>
  );
}
