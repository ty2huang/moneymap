import type { ReactNode } from "react";
import { Brand } from "../app/Brand";
import { Command } from "./Command";

const REPOSITORY = "https://github.com/ty2huang/moneymap";
const RELEASE = `${REPOSITORY}/releases/latest`;
// The names have no version in them, so these links always lead to the newest release.
const fileUrl = (name: string) => `${RELEASE}/download/${name}`;

export const DownloadPage = () => (
  <div className="download">
    <header className="download-top">
      <Brand />
      <a className="btn btn-secondary" href="/">
        Open MoneyMap
      </a>
    </header>
    <main className="download-main">
      <div className="download-intro">
        <h1>Install MoneyMap Server</h1>
        <p>
          It keeps your household’s records on a computer at home, and lets your household reach
          them from anywhere. Pick a computer that stays on.
        </p>
      </div>
      <div className="download-systems">
        <Windows />
        <Linux />
      </div>
      <AfterInstalling />
      <Questions />
    </main>
  </div>
);

const System = ({
  name,
  needs,
  children,
}: {
  name: string;
  needs: string;
  children: ReactNode;
}) => (
  <section className="card download-system">
    <h2>{name}</h2>
    <p className="muted">{needs}</p>
    {children}
  </section>
);

const Windows = () => (
  <System name="Windows" needs="Windows 10 or 11">
    <a className="btn btn-primary btn-lg" href={fileUrl("MoneyMap-Server-Setup.exe")}>
      Download for Windows
    </a>
    <p>
      Open the downloaded file. Windows will warn you that it doesn’t know it: choose{" "}
      <strong>More info</strong>, then <strong>Run anyway</strong>.{" "}
      <a href="#windows-warning">Why?</a>
    </p>
    <h3>Without the desktop app</h3>
    <p>
      Right-click the Start button, choose <strong>Terminal (Admin)</strong> or{" "}
      <strong>PowerShell (Admin)</strong>, and paste this:
    </p>
    <Command text={`irm ${fileUrl("install.ps1")} | iex`} />
  </System>
);

const Linux = () => (
  <System name="Linux" needs="64-bit, with systemd">
    <a className="btn btn-primary btn-lg" href={fileUrl("moneymap-server-linux-amd64.deb")}>
      Download for Ubuntu or Debian
    </a>
    <p>
      For Ubuntu 24.04, Debian 13, or newer. On an ARM computer, get{" "}
      <a href={fileUrl("moneymap-server-linux-arm64.deb")}>the ARM version</a>. Install the file,
      open MoneyMap Server from your apps, and choose <strong>Set up MoneyMap Server</strong>.
    </p>
    <h3>Without the desktop app</h3>
    <p>
      Works on other systems too, including Raspberry Pi OS. Paste this in a terminal, without sudo:
    </p>
    <Command text={`curl -fsSL ${fileUrl("install.sh")} | sh`} />
  </System>
);

const AfterInstalling = () => (
  <section className="download-section">
    <h2>Then connect it to your household</h2>
    <ol className="download-steps">
      <li>
        <strong>Get the pairing code.</strong> The desktop app shows it, and so does{" "}
        <a href="http://localhost:47821" target="_blank" rel="noopener">
          localhost:47821
        </a>{" "}
        on the same computer. Without a screen, run <code>moneymap-server status</code>.
      </li>
      <li>
        <strong>Sign in.</strong> On any device, <a href="/">open MoneyMap</a> and sign in with
        Google.
      </li>
      <li>
        <strong>Create your household.</strong> Type the pairing code when it asks where to keep the
        records.
      </li>
      <li>
        <strong>Set up backups.</strong> Your records are only on that computer, so choose a folder
        on another drive in the desktop app, or run{" "}
        <code>moneymap-server backup folder &lt;folder&gt;</code>. It makes a backup every night.
      </li>
      <li>
        <strong>Save your recovery key</strong> somewhere other than that computer. It’s in the
        desktop app, or run <code>moneymap-server backup key</code>. Without it, nobody can open
        your backups, not even you.
      </li>
    </ol>
  </section>
);

const Question = ({ title, id, children }: { title: string; id?: string; children: ReactNode }) => (
  <details>
    <summary>{title}</summary>
    {/* On the text, not the <details>, because browsers open it only for links to something inside. */}
    <div id={id}>{children}</div>
  </details>
);

const Questions = () => (
  <section className="download-section">
    <h2>Good to know</h2>
    <Question id="windows-warning" title="Why does Windows warn me?">
      <p>
        MoneyMap Server isn’t signed with a paid certificate yet, so Windows doesn’t know who made
        it and says that it “protected your PC”. Only choose <strong>Run anyway</strong> if you got
        the file from this page. The command doesn’t show the warning, because Windows checks only
        files that a browser downloaded.
      </p>
      <p>
        If Smart App Control is on in Windows 11, it can block the program completely, with no way
        to allow only this one.
      </p>
    </Question>
    <Question title="How do I check that a download is genuine?">
      <p>
        The install commands compare the download with its published checksum by themselves. For a
        file you downloaded in the browser, compare it with the{" "}
        <a href={fileUrl("SHA256SUMS")}>list of SHA-256 checksums</a>.
      </p>
      <p>
        GitHub also records that each file was built from the{" "}
        <a href={REPOSITORY}>public source code</a>. With GitHub’s command line program, you can
        check that too:
      </p>
      <Command text="gh attestation verify <file> --repo ty2huang/moneymap" />
    </Question>
    <Question title="How do I update it?">
      <p>
        Download and install it again, or run the same command again. Your records and the
        connection to your household stay as they are.{" "}
        <a href={RELEASE}>See what’s new in the latest version</a>.
      </p>
      <p>
        On Linux, if you used the command before and now installed the desktop app, run this once to
        switch the server to the new version:
      </p>
      <Command text="/usr/lib/moneymap/moneymap-server install" />
    </Question>
    <Question title="How do I uninstall it?">
      <p>
        With the desktop app, uninstall it under Installed apps in Windows Settings, or with{" "}
        <code>sudo apt remove moneymap-server</code> on Linux. Without it, run this in a new
        terminal. On Windows, open that as administrator:
      </p>
      <Command text="moneymap-server uninstall" />
      <p>
        It keeps your records, in <code>C:\ProgramData\MoneyMap</code> on Windows and{" "}
        <code>~/.local/share/moneymap</code> on Linux. Delete that folder too if you don’t want them
        anymore. That can’t be undone.
      </p>
    </Question>
  </section>
);
