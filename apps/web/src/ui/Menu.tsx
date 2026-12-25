import type { IconName } from "@moneymap/client/look/icons";
import { Fragment, type ReactNode, type RefObject, useMemo } from "react";
import {
  Menu as AriaMenu,
  Header,
  MenuItem,
  MenuSection,
  Popover,
  Separator,
} from "react-aria-components";
import { Icon } from "./Icon";

export type MenuEntry =
  | {
      // Needed if two entries can have the same label.
      id?: string;
      label: string;
      icon?: IconName;
      meta?: ReactNode;
      isActive?: boolean;
      isDanger?: boolean;
      isDisabled?: boolean;
      onAction: () => void;
    }
  // Between groups. The header is for the group after it.
  | { divider: string; header?: string };

type Action = Exclude<MenuEntry, { divider: string }>;
interface Group {
  id: string;
  header: ReactNode;
  entries: Action[];
}

const MIN_WIDTH = 200;

interface Props {
  label: string;
  header?: ReactNode;
  entries: MenuEntry[];
  anchor: Element;
  at?: { x: number; y: number } | undefined;
  placement?: "bottom start" | "bottom end" | "top start";
  onClose: () => void;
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
  const groups: Group[] = [{ id: "first", header, entries: [] }];
  for (const entry of entries) {
    if ("divider" in entry) groups.push({ id: entry.divider, header: entry.header, entries: [] });
    else groups.at(-1)?.entries.push(entry);
  }
  return (
    <Popover
      className="menu"
      style={{ minWidth: point ? MIN_WIDTH : Math.max(MIN_WIDTH, anchor.clientWidth) }}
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
        {groups.map((group, i) => (
          <Fragment key={group.id}>
            {i > 0 && <Separator className="menu-divider" />}
            {group.header ? (
              <MenuSection>
                <Header className="menu-header">{group.header}</Header>
                {group.entries.map(itemOf)}
              </MenuSection>
            ) : (
              group.entries.map(itemOf)
            )}
          </Fragment>
        ))}
      </AriaMenu>
    </Popover>
  );
}

const itemOf = (entry: Action) => (
  <MenuItem
    key={entry.id ?? entry.label}
    className={`menu-item ${entry.isDanger ? "is-danger" : ""}`}
    textValue={entry.label}
    isDisabled={entry.isDisabled ?? false}
    onAction={entry.onAction}
  >
    {entry.icon && <Icon name={entry.icon} size={16} />}
    <span className="menu-label">{entry.label}</span>
    {entry.meta && <span className="menu-meta">{entry.meta}</span>}
    {entry.isActive && <Icon name="check" size={16} className="menu-check" />}
  </MenuItem>
);
