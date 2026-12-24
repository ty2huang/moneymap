// Builds the desktop app for the system it runs on: node packaging/build.ts [version]
// A version like 1.2.3-staging.4 makes it the one for MoneyMap Server (Staging).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { platform } from "node:os";
import { dirname } from "node:path";

const desktop = dirname(import.meta.dirname);
const version = process.argv[2] ?? "0.0.0";
const isWindows = platform() === "win32";

const run = (command: string, ...args: string[]) =>
  // On Windows, pnpm is a script, which only a shell can start.
  execFileSync(command, args, { cwd: desktop, stdio: "inherit", shell: command === "pnpm" });

run("pnpm", "build");
const linkerFlags = ["-s", "-w"];
const isStaging = version.includes("-staging.");
if (isStaging) {
  linkerFlags.push("-X", "github.com/ty2huang/moneymap/apps/server/internal/edition.name=staging");
}
// Windows only has numbers in a file's version.
const fileVersion = version.replace("-staging.", ".");
// What Windows shows about the program.
function resources(): string {
  const real = "packaging/winres.json";
  if (!isStaging) return real;
  const staging = "bin/winres.json";
  mkdirSync(`${desktop}/bin`, { recursive: true });
  writeFileSync(
    `${desktop}/${staging}`,
    readFileSync(`${desktop}/${real}`, "utf8")
      .replaceAll("MoneyMap Server", "MoneyMap Server (Staging)")
      .replace("icon.ico", "../packaging/staging/icon.ico"),
  );
  return staging;
}
if (isWindows) {
  // Go adds the icon and manifest from the .syso file it finds next to the code.
  run(
    "go",
    "run",
    "github.com/tc-hib/go-winres@v0.3.3",
    "make",
    "--in",
    resources(),
    "--arch",
    "amd64",
    "--product-version",
    fileVersion,
    "--file-version",
    fileVersion,
  );
  linkerFlags.push("-H", "windowsgui");
}
const program = `bin/moneymap-server-desktop${isWindows ? ".exe" : ""}`;
run(
  "go",
  "build",
  "-trimpath",
  "-tags",
  "production",
  "-ldflags",
  linkerFlags.join(" "),
  "-o",
  program,
  ".",
);
