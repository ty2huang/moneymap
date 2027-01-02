import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// This runs before anything is installed, so it can only import what comes with Node.js.

function run(command: string, folder = "") {
  console.log(`\n> ${command}${folder && ` (in ${folder})`}`);
  const cwd = fileURLToPath(new URL(`../${folder}`, import.meta.url));
  // Without a shell, Windows can't start pnpm, which is a .cmd file there.
  const { status } = spawnSync(command, { cwd, shell: true, stdio: "inherit" });
  if (status !== 0) {
    console.error(`\nSetup stopped: "${command}" failed.`);
    process.exit(1);
  }
}

run("pnpm install --frozen-lockfile");
for (const module of ["packages/contract", "apps/server", "apps/server/desktop"]) {
  run("go mod download", module);
}
