import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";
import { Command } from "./Command";
import { QrCode } from "./QrCode";
import { type System, SystemLogo } from "./SystemLogo";
import { ANDROID_APP, DOWNLOADS, SERVER } from "./server";
import { WindowsWarning } from "./WindowsWarning";

const { windowsApp, linuxApps, commands } = SERVER;

const FileLink = ({ href, label, children }: { href: string; label: string; children: string }) => (
  <a className="btn btn-primary" href={href} aria-label={label}>
    <Icon name="download" size={18} /> {children}
  </a>
);

interface Offer {
  system: System;
  /** Undefined for what's coming soon. */
  available?: {
    needs: string;
    get: ReactNode;
    /** For visitors on another system: on this one, the top of the page says it. */
    note?: ReactNode;
  };
}

interface Product {
  id: string;
  name: string;
  about: string;
  offers: Offer[];
}

const DESKTOP: Product = {
  id: "desktop",
  name: `${SERVER.name} Desktop`,
  about: "The server, with an app to look after it.",
  offers: [
    {
      system: "windows",
      available: {
        needs: "10 or 11",
        get: (
          <FileLink href={windowsApp} label="Download for Windows">
            Download
          </FileLink>
        ),
        note: <WindowsWarning />,
      },
    },
    {
      system: "linux",
      available: {
        needs: "Ubuntu 24.04, Debian 13, or newer",
        get: (
          <>
            <FileLink href={linuxApps.x64} label="Download for Linux on x64">
              x64
            </FileLink>
            <FileLink href={linuxApps.arm64} label="Download for Linux on ARM64">
              ARM64
            </FileLink>
          </>
        ),
      },
    },
    { system: "mac" },
  ],
};

const CLI: Product = {
  id: "cli",
  name: `${SERVER.name} CLI`,
  about: "Only the server. One command installs it.",
  offers: [
    {
      system: "windows",
      available: {
        needs: "PowerShell, as administrator",
        get: <Command system="Windows" text={commands.windows} />,
      },
    },
    {
      system: "linux",
      available: {
        needs: "x64 or ARM64, also Raspberry Pi",
        get: <Command system="Linux" text={commands.linux} />,
      },
    },
    { system: "mac" },
  ],
};

const MOBILE: Product = {
  id: "mobile",
  name: `${ANDROID_APP.name} Mobile App`,
  about: "Your household’s records on your phone.",
  offers: [
    {
      system: "android",
      available: {
        needs: "7 or later",
        get: (
          <FileLink href={ANDROID_APP.file} label="Download for Android">
            Download
          </FileLink>
        ),
      },
    },
    { system: "iphone" },
  ],
};

function productsFor(system: System | undefined): Product[] {
  if (system === "android" || system === "iphone") return [MOBILE, DESKTOP, CLI];
  return system === "linux" ? [CLI, DESKTOP, MOBILE] : [DESKTOP, CLI, MOBILE];
}

/** Everything there is, with what's for the visitor's own system first. */
export const AllDownloads = ({ system }: { system: System | undefined }) => (
  <div className="site-width downloads">
    {productsFor(system).map(({ id, name, about, offers }) => (
      <section key={id} id={id}>
        <div>
          <h2>{name}</h2>
          <p>{about}</p>
          {id === MOBILE.id && system !== "android" && system !== "iphone" && <PhoneCode />}
        </div>
        <div className="download-rows">
          {[...offers]
            .sort((a, b) => Number(b.system === system) - Number(a.system === system))
            .map((offer) => (
              <Row key={offer.system} {...offer} isOwn={offer.system === system} />
            ))}
        </div>
      </section>
    ))}
  </div>
);

// Leads to this page instead of the file, so that an iPhone doesn't get an app that it can't open.
const PhoneCode = () => (
  <div className="download-code">
    <QrCode text={window.location.origin + DOWNLOADS} label="QR code for this page" />
    <p>Scan it with your Android phone to get the app.</p>
  </div>
);

const NAMES: Record<System, string> = {
  windows: "Windows",
  linux: "Linux",
  mac: "Mac",
  android: "Android",
  iphone: "iPhone and iPad",
};

const Row = ({ system, available, isOwn }: Offer & { isOwn: boolean }) => (
  <div className="download-row">
    <span className="download-logo">
      <SystemLogo system={system} size={22} />
    </span>
    <div className="download-system">
      <h3>{NAMES[system]}</h3>
      {available && <p>{available.needs}</p>}
      {available?.note && !isOwn && <p>{available.note}</p>}
    </div>
    {available ? (
      <div className="download-get">{available.get}</div>
    ) : (
      <span className="download-soon">
        <Icon name="clock" size={16} /> Coming soon
      </span>
    )}
  </div>
);
