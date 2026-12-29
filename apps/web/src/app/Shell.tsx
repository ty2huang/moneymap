import type { IconName } from "@moneymap/client/look/icons";
import { Link, type LinkProps, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { type ComponentType, type KeyboardEvent, type ReactNode, useState } from "react";
import { BackupAlert } from "../backups/BackupAlert";
import { BackupResult } from "../backups/BackupResult";
import { UnsetLimits } from "../contributions/UnsetLimits";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { Avatar } from "./Avatar";
import { Brand } from "./Brand";
import { useHousehold, useHouseholdState } from "./household";
import { PageHeader } from "./PageHeader";
import { ReviewChanges } from "./ReviewChanges";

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
      { label: "Assets", icon: "home", to: "/assets" },
      { label: "Holdings", icon: "briefcase", to: "/holdings" },
      {
        label: "Contribution limits",
        icon: "gauge",
        to: "/contribution-limits",
        Alert: UnsetLimits,
      },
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
      { label: "Preferences", icon: "sliders", to: "/preferences" },
      { label: "Household", icon: "users", to: "/household", Alert: BackupAlert },
      { label: "Home server", icon: "server", to: "/home-server", Alert: BackupAlert },
    ],
  },
];

// Pages that open without the household's records.
const NO_RECORDS = ["/household", "/home-server"];

export interface UserMenu {
  // Under the person's name.
  detail: string;
  label: string;
  header: ReactNode;
  // How many of the person's devices ask to be approved. Missing in local mode, which has no page about devices.
  waitingDevices?: number;
  entries: MenuEntry[];
}

export interface Switcher {
  current: string;
  // What's wrong with its server, such as "its server is updating".
  issue?: string | undefined;
  // Called when its menu opens.
  onOpen: () => void;
  entries: MenuEntry[];
}

interface Props {
  userMenu: UserMenu;
  // Missing in local mode, which only has one household.
  switcher?: Switcher | undefined;
  // Null without a household page, as in local mode.
  waitingInHousehold: number | null;
  // Shown in place of each page that needs the household's records.
  insteadOfRecords?: ReactNode;
}

const titleOf = (path: string) =>
  NAV.flatMap(({ items }) => items).find(({ to }) => to === path)?.label ?? "";

export function Shell({ userMenu, switcher, waitingInHousehold, insteadOfRecords }: Props) {
  const path = useLocation({ select: ({ pathname }) => pathname });
  const title = titleOf(path);
  const navigate = useNavigate();
  const { waitingDevices } = userMenu;
  const { me } = useHousehold();
  const epoch = useHouseholdState((s) => s.epoch);
  const isOffline = useHouseholdState((s) => s.outage === "long");
  const issue = switcher?.issue ?? (isOffline ? "its server is offline" : null);
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [menu, setMenu] = useState<{ of: "user" | "switcher"; anchor: Element } | null>(null);

  // The household page has what the home server page does, and more.
  const hasHouseholdPage = waitingInHousehold !== null;

  const closeNav = () => setIsNavOpen(false);
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") closeNav();
  };

  const devicesEntry: MenuEntry[] =
    waitingDevices === undefined
      ? []
      : [
          {
            label: "Your devices",
            icon: "laptop",
            meta: waitingDevices > 0 && (
              <span className="count-pill nav-count">{waitingDevices}</span>
            ),
            onAction() {
              closeNav();
              void navigate({ to: "/devices" });
            },
          },
        ];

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
          <span className="count-pill nav-count">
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
        {switcher && (
          <button
            type="button"
            className="hh-switcher"
            aria-haspopup="menu"
            aria-label={`Switch household. Current: ${switcher.current}${issue ? `, ${issue}` : ""}`}
            onClick={(e) => {
              switcher.onOpen();
              setMenu({ of: "switcher", anchor: e.currentTarget });
            }}
            onKeyDown={closeOnEscape}
          >
            <span className="hh-avatar">
              {switcher.current.charAt(0).toUpperCase()}
              {issue && <span className="hh-off" />}
            </span>
            <span className="hh-text">
              <span className="hh-label">Household</span>
              <span className="hh-name">{switcher.current}</span>
            </span>
            <Icon name="selector" size={16} />
          </button>
        )}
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
                  .filter(({ to }) => to !== (hasHouseholdPage ? "/home-server" : "/household"))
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
            onClick={(e) => setMenu({ of: "user", anchor: e.currentTarget })}
            onKeyDown={closeOnEscape}
          >
            <Avatar person={me} />
            <span className="user-meta">
              <span className="user-name">{me.name}</span>
              <span className="user-email">{userMenu.detail}</span>
            </span>
            {!!waitingDevices && (
              <span className="count-pill nav-count">
                {waitingDevices}
                <span className="sr-only"> waiting for approval</span>
              </span>
            )}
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
            aria-label={[
              "Open navigation",
              ...(waitingInHousehold ? [`${waitingInHousehold} waiting to join`] : []),
              ...(waitingDevices ? [`${waitingDevices} waiting for approval`] : []),
            ].join(", ")}
            aria-expanded={isNavOpen}
            onClick={() => setIsNavOpen(true)}
            onKeyDown={closeOnEscape}
          >
            <Icon name="menu" />
            {(!!waitingInHousehold || !!waitingDevices) && <span className="nav-dot" />}
          </button>
          <Brand />
        </header>
        <ReviewChanges />
        <main className="main" id="main" tabIndex={-1}>
          {insteadOfRecords && title && !NO_RECORDS.includes(path) ? (
            <>
              <PageHeader title={title} canEdit />
              {insteadOfRecords}
            </>
          ) : (
            // A restore invalidates every open record draft, including ones behind a history or delete dialog.
            <Outlet key={NO_RECORDS.includes(path) || path === "/devices" ? "settings" : epoch} />
          )}
        </main>
      </div>
      {menu?.of === "user" && (
        <Menu
          label={userMenu.label}
          header={userMenu.header}
          entries={[...devicesEntry, ...userMenu.entries]}
          anchor={menu.anchor}
          placement="top start"
          onClose={() => setMenu(null)}
        />
      )}
      {menu?.of === "switcher" && switcher && (
        <Menu
          label="Switch household"
          header="Your households"
          entries={switcher.entries}
          anchor={menu.anchor}
          placement="bottom start"
          onClose={() => setMenu(null)}
        />
      )}
      <BackupResult />
    </div>
  );
}

function Connection() {
  const isDown = useHouseholdState((s) => s.outage !== "none");
  const unsaved = useHouseholdState((s) => s.unsaved - s.review.length);

  if (!isDown) {
    return (
      <div className="conn" role="status">
        {unsaved > 0 && "Saving…"}
      </div>
    );
  }
  const changes = `${unsaved} change${unsaved === 1 ? "" : "s"}`;
  return (
    <div className="conn is-waiting" role="status">
      {unsaved ? `Reconnecting. ${changes} not confirmed yet` : "Reconnecting…"}
    </div>
  );
}
