/* What's around every page: the sidebar, or a menu button on small screens, and how the connection is doing. */
import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "../ui/Icon";
import { Menu } from "../ui/Menu";
import { toast } from "../ui/toast";
import { Avatar } from "./Avatar";
import { Brand } from "./Brand";
import { useHousehold, useHouseholdState } from "./household";

interface NavItem {
  label: string;
  icon: IconName;
  /** Missing on pages that aren't built yet. They're shown so it's clear what's coming. */
  to?: "/transactions";
}

const NAV: { label?: string; items: NavItem[] }[] = [
  { items: [{ label: "Overview", icon: "grid" }] },
  {
    label: "Activity",
    items: [
      { label: "Transactions", icon: "list", to: "/transactions" },
      { label: "Transfers", icon: "transfer" },
      { label: "Investments", icon: "trending" },
    ],
  },
  {
    label: "Balances",
    items: [
      { label: "Accounts", icon: "wallet" },
      { label: "Holdings", icon: "briefcase" },
      { label: "Assets", icon: "home" },
      { label: "Contribution limits", icon: "gauge" },
    ],
  },
  {
    label: "Reports",
    items: [
      { label: "Income & expenses", icon: "bars" },
      { label: "Net worth", icon: "lineChart" },
    ],
  },
  {
    label: "Setup",
    items: [
      { label: "Categories", icon: "tag" },
      { label: "Household", icon: "users" },
      { label: "Preferences", icon: "sliders" },
    ],
  },
];

const ROLES = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export function Shell({ onSwitchPerson }: { onSwitchPerson: (userId: string) => void }) {
  const { me, people } = useHousehold();
  const { pathname } = useLocation();
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [userMenu, setUserMenu] = useState<Element | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: closes when the page changes
  useEffect(() => setIsNavOpen(false), [pathname]);
  useEffect(() => {
    if (!isNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsNavOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isNavOpen]);

  const itemOf = ({ label, icon, to }: NavItem) =>
    to ? (
      <Link key={label} to={to} className="nav-item" activeProps={{ className: "is-active" }}>
        <Icon name={icon} />
        <span>{label}</span>
      </Link>
    ) : (
      <button
        key={label}
        type="button"
        className="nav-item is-soon"
        onClick={() => toast(`${label} isn’t built yet.`, "info")}
      >
        <Icon name={icon} />
        <span>{label}</span>
        <span className="soon-tag">Soon</span>
      </button>
    );

  return (
    <div className={`shell ${isNavOpen ? "nav-open" : ""}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <Brand />
        </div>
        <nav className="nav">
          {NAV.map(({ label, items }) => (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset is for forms
            <div key={label ?? ""} className="nav-section" role="group" aria-label={label}>
              {label && (
                <div className="nav-heading" aria-hidden="true">
                  {label}
                </div>
              )}
              {items.map(itemOf)}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Connection />
          <button
            type="button"
            className="user-btn"
            aria-haspopup="menu"
            onClick={(e) => setUserMenu(e.currentTarget)}
          >
            <Avatar person={me} />
            <span className="user-meta">
              <span className="user-name">{me.name}</span>
              <span className="user-email">{ROLES[me.role]}</span>
            </span>
            <Icon name="selector" size={16} />
          </button>
        </div>
      </aside>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keyboard has Escape */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard has Escape */}
      <div className="scrim" onClick={() => setIsNavOpen(false)} />
      <div className="main-wrap">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn nav-toggle"
            aria-label="Open navigation"
            aria-expanded={isNavOpen}
            onClick={() => setIsNavOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <Brand />
        </header>
        <main className="main" id="main">
          <Outlet />
        </main>
      </div>
      {userMenu && (
        <Menu
          label="Who’s using MoneyMap"
          header="Use MoneyMap as"
          anchor={userMenu}
          placement="top start"
          onClose={() => setUserMenu(null)}
          entries={people.map((p) => ({
            label: p.name,
            meta: ROLES[p.role],
            isActive: p.userId === me.userId,
            onAction: () => onSwitchPerson(p.userId),
          }))}
        />
      )}
    </div>
  );
}

/* A short break isn't worth mentioning. */
const PATIENCE_MS = 3000;

function Connection() {
  const downSince = useHouseholdState((s) => s.downSince);
  const unsaved = useHouseholdState((s) => s.unsaved);
  const [isDown, setIsDown] = useState(false);
  useEffect(() => {
    setIsDown(false);
    if (downSince === null) return;
    const timer = setTimeout(() => setIsDown(true), downSince + PATIENCE_MS - Date.now());
    return () => clearTimeout(timer);
  }, [downSince]);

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
