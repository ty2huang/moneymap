// Staging has a server of its own, which can be on the same computer as the real one.
const isStaging = import.meta.env.VITE_STAGING === "true";

export const REPOSITORY = "https://github.com/ty2huang/moneymap";
// The names have no version in them, so these links always lead to the newest release.
const fileUrl = (name: string) => `${REPOSITORY}/releases/latest/download/${name}`;

interface Server {
  name: string;
  windowsApp: string;
  linuxApps?: { x64: string; arm64: string };
  commands?: { windows: string; linux: string };
}

// The server that connects to this web app. Staging's is only built as an app for Windows.
export const SERVER: Server = isStaging
  ? {
      name: "MoneyMap Server (Staging)",
      windowsApp: `${REPOSITORY}/releases/download/staging/MoneyMap-Server-Staging-Setup.exe`,
    }
  : {
      name: "MoneyMap Server",
      windowsApp: fileUrl("MoneyMap-Server-Setup.exe"),
      linuxApps: {
        x64: fileUrl("moneymap-server-linux-amd64.deb"),
        arm64: fileUrl("moneymap-server-linux-arm64.deb"),
      },
      commands: {
        windows: `irm ${fileUrl("install.ps1")} | iex`,
        linux: `curl -fsSL ${fileUrl("install.sh")} | sh`,
      },
    };

export const DOWNLOAD_PAGE = "/download";
