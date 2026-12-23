import { Link, type LinkProps, Outlet } from "@tanstack/react-router";
import { type ComponentType, type KeyboardEvent, useState } from "react";
import { BackupAlert } from "../backups/BackupAlert";
import { Icon, type IconName } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Avatar } from "./Avatar";
import { Brand } from "./Brand";
import { useHousehold, useHouseholdState } from "./household";

interface NavItem {
  label: string;
  icon: IconName;
  to: NonNullable<LinkProps["to"]>;
  Alert?: ComponentType;
}

const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ label: "Overview", icon: "grid", to: "/" }] },
  {
    label: "Activity",
    items: [
      { label: "Transactions", icon: "list", to: "/transactions" },
      { label: "Transfers", icon: "transfer", to: "/transfers" },
      { label: "Investments", icon: "trending", to: "/investments" },
    ],
  },
  {
    label: "Balances",
    items: [
      { label: "Accounts", icon: "wallet", to: "/accounts" },
      { label: "Holdings", icon: "briefcase", to: "/holdings" },
      { label: "Assets", icon: "home", to: "/assets" },
      { label: "Contribution limits", icon: "gauge", to: "/contribution-limits" },
    ],
  },
  {
    label: "Reports",
    items: [
      { label: "Income & expenses", icon: "bars", to: "/income-expenses" },
      { label: "Net worth", icon: "lineChart", to: "/net-worth" },
    ],
  },
  {
    label: "Setup",
    items: [
      { label: "Categories", icon: "tag", to: "/categories" },
      { label: "Household", icon: "users", to: "/household" },
      { label: "Preferences", icon: "sliders", to: "/preferences" },
      { label: "Home server", icon: "server", to: "/home-server", Alert: BackupAlert },
    ],
  },
];

export const ROLES = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export interface UserMenu {
  label: string;
  header?: string;
  entries: MenuEntry[];
}

interface Props {
  userMenu: UserMenu;
  // Null without a household page, as in local mode.
  waitingInHousehold: number | null;
}

export function Shell({ userMenu, waitingInHousehold }: Props) {
  const { me } = useHousehold();
  const role = useHouseholdState((s) => s.role);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [userMenuAnchor, setUserMenuAnchor] = useState<Element | null>(null);

  const closeNav = () => setIsNavOpen(false);
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") closeNav();
  };

  const itemOf = ({ label, icon, to, Alert }: NavItem) => (
    <li key={label}>
      <Link
        to={to}
        className="nav-item"
        activeProps={{ className: "is-active" }}
        onClick={closeNav}
        onKeyDown={closeOnEscape}
      >
        <Icon name={icon} />
        <span>{label}</span>
        {to === "/household" && !!waitingInHousehold && (
          <span className="count-pill">
            {waitingInHousehold}
            <span className="sr-only"> asking to join</span>
          </span>
        )}
        {Alert && <Alert />}
      </Link>
    </li>
  );

  return (
    <div className={`shell ${isNavOpen ? "nav-open" : ""}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <Brand />
        </div>
        <nav className="nav">
          {NAV.map(({ label, items }) => (
            <div key={label ?? ""} className="nav-section">
              {label && (
                <div className="nav-heading" aria-hidden="true">
                  {label}
                </div>
              )}
              <ul aria-label={label}>
                {items
                  .filter(({ to }) => to !== "/household" || waitingInHousehold !== null)
                  .map(itemOf)}
              </ul>
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Connection />
          <button
            type="button"
            className="user-btn"
            aria-haspopup="menu"
            onClick={(e) => setUserMenuAnchor(e.currentTarget)}
            onKeyDown={closeOnEscape}
          >
            <Avatar person={me} />
            <span className="user-meta">
              <span className="user-name">{me.name}</span>
              <span className="user-email">{ROLES[role]}</span>
            </span>
            <Icon name="selector" size={16} />
          </button>
        </div>
      </aside>
      <button
        type="button"
        className="scrim"
        tabIndex={-1}
        aria-label="Close navigation"
        onClick={closeNav}
      />
      <div className="main-wrap">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn nav-toggle"
            aria-label="Open navigation"
            aria-expanded={isNavOpen}
            onClick={() => setIsNavOpen(true)}
            onKeyDown={closeOnEscape}
          >
            <Icon name="menu" />
          </button>
          <Brand />
        </header>
        <main className="main" id="main">
          <Outlet />
        </main>
      </div>
      {userMenuAnchor && (
        <Menu
          {...userMenu}
          anchor={userMenuAnchor}
          placement="top start"
          onClose={() => setUserMenuAnchor(null)}
        />
      )}
    </div>
  );
}

function Connection() {
  const isDown = useHouseholdState((s) => s.outage !== "none");
  const unsaved = useHouseholdState((s) => s.unsaved);

  if (!isDown) {
    return (
      <div className="conn" role="status">
        {unsaved ? "Saving…" : "Connected"}
      </div>
    );
  }
  const changes = `${unsaved} change${unsaved === 1 ? "" : "s"}`;
  return (
    <div className="conn is-waiting" role="status">
      {unsaved ? `Reconnecting. ${changes} not saved yet` : "Reconnecting…"}
    </div>
  );
}
