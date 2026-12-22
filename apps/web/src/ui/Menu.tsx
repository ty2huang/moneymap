/* A floating menu, under what opened it or at the pointer. */
import { type RefObject, useMemo } from "react";
import {
  Menu as AriaMenu,
  Header,
  MenuItem,
  MenuSection,
  Popover,
  Separator,
} from "react-aria-components";
import { Icon, type IconName } from "./Icon";

export type MenuEntry =
  | {
      label: string;
      icon?: IconName;
      meta?: string;
      isActive?: boolean;
      isDanger?: boolean;
      onAction: () => void;
    }
  | "divider";

interface Props {
  label: string;
  header?: string;
  entries: MenuEntry[];
  /** What it opens under. */
  anchor: Element;
  /** Opens it at the pointer instead. */
  at?: { x: number; y: number } | undefined;
  placement?: "bottom start" | "bottom end" | "top start";
  onClose: () => void;
  /** What gets focus once it's closed, if not what had it. */
  returnFocus?: () => HTMLElement | null;
}

export function Menu({
  label,
  header,
  entries,
  anchor,
  at,
  placement = "bottom end",
  onClose,
  returnFocus,
}: Props) {
  const trigger = useMemo<RefObject<Element | null>>(() => ({ current: anchor }), [anchor]);
  const x = at?.x;
  const y = at?.y;
  const point = useMemo(
    () => (x === undefined || y === undefined ? undefined : () => new DOMRect(x, y, 0, 0)),
    [x, y],
  );
  const items = entries.map((entry, i) =>
    entry === "divider" ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the entries don't change while it's open
      <Separator key={i} className="menu-divider" />
    ) : (
      <MenuItem
        // biome-ignore lint/suspicious/noArrayIndexKey: the entries don't change while it's open
        key={i}
        className={`menu-item ${entry.isDanger ? "is-danger" : ""}`}
        textValue={entry.label}
        onAction={entry.onAction}
      >
        {entry.icon && <Icon name={entry.icon} size={16} />}
        <span className="menu-label">{entry.label}</span>
        {entry.meta && <span className="menu-meta">{entry.meta}</span>}
        {entry.isActive && <Icon name="check" size={16} className="menu-check" />}
      </MenuItem>
    ),
  );
  return (
    <Popover
      className="menu"
      triggerRef={trigger}
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      placement={point ? "bottom start" : placement}
      offset={point ? 0 : 6}
      {...(point && { getTargetRect: point })}
      {...(returnFocus && { restoreFocus: returnFocus })}
    >
      <AriaMenu aria-label={label} autoFocus="first" onClose={onClose} className="menu-items">
        {header ? (
          <MenuSection>
            <Header className="menu-header">{header}</Header>
            {items}
          </MenuSection>
        ) : (
          items
        )}
      </AriaMenu>
    </Popover>
  );
}
