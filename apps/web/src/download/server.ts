// Staging has a server of its own, which can be on the same computer as the real one.
const isStaging = import.meta.env.VITE_STAGING === "true";

export const REPOSITORY = "https://github.com/ty2huang/moneymap";
export const INSTALL_GUIDE = `${REPOSITORY}/blob/main/docs/install.md`;
// The names have no version in them, so these links always lead to the newest release.
const fileUrl = (name: string) => `${REPOSITORY}/releases/latest/download/${name}`;
// Always has a copy of the newest staging build.
const stagingUrl = (name: string) => `${REPOSITORY}/releases/download/staging/${name}`;

interface Server {
  name: string;
  // Its name in a terminal.
  command: string;
  // Shows the pairing code, on the computer that has the server.
  setupPage: string;
  guide: string;
  windowsApp: string;
  linuxApps: { x64: string; arm64: string };
  commands: { windows: string; linux: string };
}

// The server that connects to this web app.
export const SERVER: Server = isStaging
  ? {
      name: "MoneyMap Server (Staging)",
      command: "moneymap-server-staging",
      setupPage: "localhost:47824",
      guide: `${REPOSITORY}/blob/main/installers/README.md#the-staging-server`,
      windowsApp: stagingUrl("MoneyMap-Server-Staging-Setup.exe"),
      linuxApps: {
        x64: stagingUrl("moneymap-server-staging-linux-amd64.deb"),
        arm64: stagingUrl("moneymap-server-staging-linux-arm64.deb"),
      },
      commands: {
        windows: `irm ${stagingUrl("install.ps1")} | iex`,
        linux: `curl -fsSL ${stagingUrl("install.sh")} | sh`,
      },
    }
  : {
      name: "MoneyMap Server",
      command: "moneymap-server",
      setupPage: "localhost:47821",
      guide: INSTALL_GUIDE,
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

export const ANDROID_APP = isStaging
  ? { name: "MoneyMap Staging", file: stagingUrl("MoneyMap-Staging.apk") }
  : { name: "MoneyMap", file: `${REPOSITORY}/releases/download/android/MoneyMap.apk` };

// The page with all of these.
export const DOWNLOADS = "/download/";
