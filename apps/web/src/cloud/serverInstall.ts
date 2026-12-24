// Staging has a server of its own, which can be on the same computer as the real one.
const isStaging = import.meta.env.VITE_STAGING === "true";

// Where people get the server that connects to this web app, and its pairing code on the computer that has it.
export const SERVER = isStaging
  ? {
      name: "MoneyMap Server (Staging)",
      download:
        "https://github.com/ty2huang/moneymap/releases/download/staging/MoneyMap-Server-Staging-Setup.exe",
      setupPage: "http://localhost:47824",
    }
  : { name: "MoneyMap Server", download: "/download", setupPage: "http://localhost:47821" };
