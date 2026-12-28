import type { Hill } from "@moneymap/client/look/contours";
import type { ReactNode } from "react";
import { Brand } from "../app/Brand";
import { ComputerRules } from "../ui/ComputerRules";
import { Contours } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { Command } from "./Command";
import { SystemLogo } from "./SystemLogo";
import { ANDROID_APP, INSTALL_GUIDE, REPOSITORY, SERVER } from "./server";
import { type VisitorSystem, visitorSystem } from "./visitorSystem";

const { name: NAME, guide, windowsApp, linuxApps, commands } = SERVER;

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
        <Intro system={visitorSystem(navigator.userAgent)} />
      </div>
    </header>
    <main className="download-main">
      <section aria-labelledby="downloads">
        <h2 id="downloads">Desktop app</h2>
        <div className="card">
          <SystemRow system="windows" name="Windows" versions="Version 10 or 11">
            <FileLink href={windowsApp} label="Download for Windows">
              Download
            </FileLink>
          </SystemRow>
          <SystemRow system="linux" name="Linux" versions="Ubuntu 24.04+, Debian 13+">
            <FileLink href={linuxApps.x64} label="Download for Linux on x64">
              x64
            </FileLink>
            <FileLink href={linuxApps.arm64} label="Download for Linux on ARM64">
              ARM64
            </FileLink>
          </SystemRow>
        </div>
      </section>
      <section aria-labelledby="command-line">
        <h2 id="command-line">Command line</h2>
        <div className="card">
          <Command label="Windows PowerShell, as administrator" text={commands.windows} />
          <Command label="Linux" text={commands.linux} />
        </div>
      </section>
      {ANDROID_APP && (
        <section aria-labelledby="phone-app">
          <h2 id="phone-app">Phone app</h2>
          <div className="card">
            <SystemRow system="android" name="Android" versions="Phones from about 2017 on">
              <FileLink href={ANDROID_APP.file} label="Download for Android">
                Download
              </FileLink>
            </SystemRow>
          </div>
        </section>
      )}
      <footer className="download-links">
        <a href={guide}>Setup guide</a>
        <a href={`${REPOSITORY}/releases`}>All releases</a>
      </footer>
    </main>
  </>
);

function Intro({ system }: { system: VisitorSystem | undefined }) {
  if (system === "android" && ANDROID_APP)
    return (
      <>
        <h1>Download {ANDROID_APP.name}</h1>
        <p>Opens your household’s records on your phone.</p>
        <a className="btn btn-light btn-lg" href={ANDROID_APP.file}>
          <Icon name="phone" size={18} /> Download for Android
        </a>
        <p className="download-note">
          Open the file to install the app. If Android asks, allow your browser to install apps.
        </p>
        <p className="download-note">
          To install {NAME}, open this page on a Windows or Linux computer.
        </p>
      </>
    );
  return (
    <>
      <h1>Download {NAME}</h1>
      <p>Keeps your household’s records on your own computer.</p>
      <ComputerRules />
      <MainDownload system={system} />
    </>
  );
}

function MainDownload({ system }: { system: VisitorSystem | undefined }) {
  if (system === "windows")
    return (
      <>
        <a className="btn btn-light btn-lg" href={windowsApp}>
          <SystemLogo system="windows" size={18} /> Download for Windows
        </a>
        <p className="download-note">
          If Windows warns you, choose More info, then Run anyway.{" "}
          <a href={`${INSTALL_GUIDE}#why-windows-warns-you`}>Why?</a>
        </p>
      </>
    );
  if (system === "linux")
    return (
      <>
        <a className="btn btn-light btn-lg" href={linuxApps.x64}>
          <SystemLogo system="linux" size={18} /> Download for Linux
        </a>
        <p className="download-note">
          Ubuntu 24.04+ or Debian 13+, x64. <a href={linuxApps.arm64}>Get ARM64</a>
        </p>
      </>
    );
  return <p className="download-note">Open this page on a Windows or Linux computer.</p>;
}

interface SystemRowProps {
  system: VisitorSystem;
  name: string;
  versions: string;
  children: ReactNode;
}

const SystemRow = ({ system, name, versions, children }: SystemRowProps) => (
  <div className="download-row">
    {system === "android" ? (
      <Icon name="phone" size={24} />
    ) : (
      <SystemLogo system={system} size={24} />
    )}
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
