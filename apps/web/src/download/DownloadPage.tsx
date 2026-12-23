import type { ReactNode } from "react";
import { Brand } from "../app/Brand";
import { Contours, type Hill } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { Command } from "./Command";
import { type System, SystemLogo } from "./SystemLogo";
import { visitorSystem } from "./visitorSystem";

const REPOSITORY = "https://github.com/ty2huang/moneymap";
const GUIDE = `${REPOSITORY}/blob/main/docs/install.md`;
// The names have no version in them, so these links always lead to the newest release.
const fileUrl = (name: string) => `${REPOSITORY}/releases/latest/download/${name}`;

const WINDOWS_APP = fileUrl("MoneyMap-Server-Setup.exe");
const LINUX_APP = fileUrl("moneymap-server-linux-amd64.deb");
const LINUX_ARM_APP = fileUrl("moneymap-server-linux-arm64.deb");

const HILLS: Hill[] = [
  { x: 1210, y: 90, rings: 9, innermost: 26, gap: 34, seed: 0.4 },
  { x: 130, y: 400, rings: 9, innermost: 30, gap: 34, seed: 2.1 },
];

export const DownloadPage = () => (
  <>
    <header className="download-hero brand-panel">
      <Contours width={1440} height={480} hills={HILLS} />
      <div className="download-top">
        <Brand isLight />
        <a href="/">Open MoneyMap</a>
      </div>
      <div className="download-intro">
        <h1>Download MoneyMap Server</h1>
        <p>Keeps your household’s records on your own computer.</p>
        <MainDownload system={visitorSystem(navigator.userAgent)} />
      </div>
    </header>
    <main className="download-main">
      <section aria-labelledby="downloads">
        <h2 id="downloads">Desktop app</h2>
        <div className="card">
          <SystemRow system="windows" name="Windows" versions="Version 10 or 11">
            <FileLink href={WINDOWS_APP} label="Download for Windows">
              Download
            </FileLink>
          </SystemRow>
          <SystemRow system="linux" name="Linux" versions="Ubuntu 24.04+, Debian 13+">
            <FileLink href={LINUX_APP} label="Download for Linux on x64">
              x64
            </FileLink>
            <FileLink href={LINUX_ARM_APP} label="Download for Linux on ARM64">
              ARM64
            </FileLink>
          </SystemRow>
        </div>
      </section>
      <section aria-labelledby="command-line">
        <h2 id="command-line">Command line</h2>
        <div className="card">
          <Command
            label="Windows PowerShell, as administrator"
            text={`irm ${fileUrl("install.ps1")} | iex`}
          />
          <Command label="Linux" text={`curl -fsSL ${fileUrl("install.sh")} | sh`} />
        </div>
      </section>
      <footer className="download-links">
        <a href={GUIDE}>Setup guide</a>
        <a href={`${REPOSITORY}/releases`}>All releases</a>
      </footer>
    </main>
  </>
);

function MainDownload({ system }: { system: System | undefined }) {
  if (system === "windows")
    return (
      <>
        <a className="btn btn-light btn-lg" href={WINDOWS_APP}>
          <SystemLogo system="windows" size={18} /> Download for Windows
        </a>
        <p className="download-note">
          If Windows warns you, choose More info, then Run anyway.{" "}
          <a href={`${GUIDE}#why-windows-warns-you`}>Why?</a>
        </p>
      </>
    );
  if (system === "linux")
    return (
      <>
        <a className="btn btn-light btn-lg" href={LINUX_APP}>
          <SystemLogo system="linux" size={18} /> Download for Linux
        </a>
        <p className="download-note">
          Ubuntu 24.04+ or Debian 13+, x64. <a href={LINUX_ARM_APP}>Get ARM64</a>
        </p>
      </>
    );
  return <p className="download-note">Open this page on a Windows or Linux computer.</p>;
}

interface SystemRowProps {
  system: System;
  name: string;
  versions: string;
  children: ReactNode;
}

const SystemRow = ({ system, name, versions, children }: SystemRowProps) => (
  <div className="download-row">
    <SystemLogo system={system} size={24} />
    <div className="download-system">
      <h3>{name}</h3>
      <p>{versions}</p>
    </div>
    <div className="download-files">{children}</div>
  </div>
);

const FileLink = ({ href, label, children }: { href: string; label: string; children: string }) => (
  <a className="btn btn-secondary" href={href} aria-label={label}>
    <Icon name="download" size={16} /> {children}
  </a>
);
