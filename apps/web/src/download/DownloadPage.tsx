import type { ReactNode } from "react";
import { Brand } from "../app/Brand";
import { Icon } from "../ui/Icon";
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
      <p className="download-early">
        <Icon name="info" />
        <span>
          MoneyMap is at an early stage and makes no backups yet. Try it with made-up records for
          now.
        </span>
      </p>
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
    <ol>
      <li>
        Right-click the Start button and choose <strong>Terminal (Admin)</strong> or{" "}
        <strong>PowerShell (Admin)</strong>.
      </li>
      <li>
        Paste this and press Enter:
        <Command text={`irm ${fileUrl("install.ps1")} | iex`} />
      </li>
    </ol>
    <p className="download-other">
      Or download the{" "}
      <a href={fileUrl("moneymap-server-windows-amd64.zip")}>program on its own (.zip)</a>.
    </p>
  </System>
);

const Linux = () => (
  <System name="Linux" needs="Any 64-bit system with systemd, including Raspberry Pi OS">
    <ol>
      <li>Open a terminal. You don’t need sudo.</li>
      <li>
        Paste this and press Enter:
        <Command text={`curl -fsSL ${fileUrl("install.sh")} | sh`} />
      </li>
    </ol>
    <p className="download-other">
      Or download the program on its own for{" "}
      <a href={fileUrl("moneymap-server-linux-amd64.tar.gz")}>Intel and AMD</a> or{" "}
      <a href={fileUrl("moneymap-server-linux-arm64.tar.gz")}>ARM</a> (.tar.gz).
    </p>
  </System>
);

const AfterInstalling = () => (
  <section className="download-section">
    <h2>Then connect it to your household</h2>
    <ol className="download-steps">
      <li>
        <strong>Get the pairing code.</strong> On the computer you installed it on, open{" "}
        <a href="http://localhost:47821" target="_blank" rel="noopener">
          localhost:47821
        </a>
        .
      </li>
      <li>
        <strong>Sign in.</strong> On any device, <a href="/">open MoneyMap</a> and sign in with
        Google.
      </li>
      <li>
        <strong>Create your household.</strong> Type the pairing code when it asks where to keep the
        records.
      </li>
    </ol>
  </section>
);

const Question = ({ title, children }: { title: string; children: ReactNode }) => (
  <details>
    <summary>{title}</summary>
    <div>{children}</div>
  </details>
);

const Questions = () => (
  <section className="download-section">
    <h2>Good to know</h2>
    <Question title="Windows warns me about the download">
      <p>
        MoneyMap Server isn’t signed with a paid certificate yet, so Windows doesn’t know who made
        it. If you open a copy you downloaded yourself, Windows may say that it “protected your PC”.
        Choose <strong>More info</strong>, then <strong>Run anyway</strong>, but only if you got it
        from this page. Installing with the command above doesn’t show this.
      </p>
      <p>
        If Smart App Control is on in Windows 11, it can block the program completely, with no way
        to allow only this one.
      </p>
    </Question>
    <Question title="How do I check that a download is genuine?">
      <p>
        The install commands compare the download with its published checksum by themselves. If you
        download a file yourself, compare it with the{" "}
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
        Run the same install command again. Your records and the connection to your household stay
        as they are. <a href={RELEASE}>See what’s new in the latest version</a>.
      </p>
    </Question>
    <Question title="How do I uninstall it?">
      <p>Run this in a new terminal. On Windows, open it as administrator:</p>
      <Command text="moneymap-server uninstall" />
      <p>
        It keeps your records, in <code>C:\ProgramData\MoneyMap</code> on Windows and{" "}
        <code>~/.local/share/moneymap</code> on Linux. Delete that folder too if you don’t want them
        anymore. That can’t be undone.
      </p>
    </Question>
  </section>
);
