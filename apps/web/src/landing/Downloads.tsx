import type { ReactNode } from "react";
import { ANDROID_APP, INSTALL_GUIDE, SERVER } from "../download/server";
import { Icon } from "../ui/Icon";
import { Command } from "./Command";
import { SystemLogo } from "./SystemLogo";

const { name, windowsApp, linuxApps, commands } = SERVER;

export const Downloads = () => (
  <section id="downloads" className="landing-pale">
    <div className="landing-width downloads">
      <div className="downloads-intro">
        <h2>Downloads</h2>
        <p>
          Start with {name}. Install it on a computer that’s always on and online, and never leaves
          your home <span className="nowrap">Wi-Fi</span>.
        </p>
        <p>On everything else, open MoneyMap in the browser. There’s nothing to install.</p>
      </div>
      <div className="downloads-files">
        <h3>{name}, for the computer at home</h3>
        <Row
          logo={<SystemLogo system="windows" size={24} />}
          system="Windows"
          versions="10 or 11"
          note={
            <>
              If Windows warns you, choose More info, then Run anyway.{" "}
              <a href={`${INSTALL_GUIDE}#why-windows-warns-you`}>Why?</a>
            </>
          }
        >
          <FileLink href={windowsApp} label="Download for Windows">
            Download
          </FileLink>
        </Row>
        <Row
          logo={<SystemLogo system="linux" size={24} />}
          system="Linux"
          versions="Ubuntu 24.04, Debian 13, or newer"
        >
          <FileLink href={linuxApps.x64} label="Download for Linux on x64">
            x64
          </FileLink>
          <FileLink href={linuxApps.arm64} label="Download for Linux on ARM64">
            ARM64
          </FileLink>
        </Row>
        <details>
          <summary>Install from the command line</summary>
          <Command label="Windows PowerShell, as administrator" text={commands.windows} />
          <Command label="Linux" text={commands.linux} />
        </details>
        {ANDROID_APP && (
          <>
            <h3>{ANDROID_APP.name}, for your phone</h3>
            <Row
              logo={<Icon name="phone" size={24} />}
              system="Android"
              versions="Version 7 or later"
              note="Open the file to install the app. If Android asks, allow your browser to install apps."
            >
              <FileLink href={ANDROID_APP.file} label="Download for Android">
                Download
              </FileLink>
            </Row>
          </>
        )}
      </div>
    </div>
  </section>
);

interface RowProps {
  logo: ReactNode;
  system: string;
  versions: string;
  note?: ReactNode;
  children: ReactNode;
}

const Row = ({ logo, system, versions, note, children }: RowProps) => (
  <div className="download-row">
    <span className="download-logo">{logo}</span>
    <div className="download-system">
      <h4>{system}</h4>
      <p>{versions}</p>
    </div>
    <div className="download-links">{children}</div>
    {note && <p className="download-note">{note}</p>}
  </div>
);

const FileLink = ({ href, label, children }: { href: string; label: string; children: string }) => (
  <a className="btn btn-primary" href={href} aria-label={label}>
    <Icon name="download" size={18} /> {children}
  </a>
);
