// Builds the desktop app for the system it runs on: node packaging/build.ts [version]
import { execFileSync } from "node:child_process";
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
if (isWindows) {
  // Go adds the icon and manifest from the .syso file it finds next to the code.
  run(
    "go",
    "run",
    "github.com/tc-hib/go-winres@v0.3.3",
    "make",
    "--in",
    "packaging/winres.json",
    "--arch",
    "amd64",
    "--product-version",
    version,
    "--file-version",
    version,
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
