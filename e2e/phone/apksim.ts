import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { realpath } from "node:fs/promises";
import { connect } from "node:net";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

// apksim takes other commands from this computer there.
const CONTROL_PORT = 47830;

/** A phone in apksim, which runs an app without an emulator: https://github.com/aglose/apksim */
export interface Simulated {
  // For adb and Maestro.
  name: string;
  // What it and the app logged.
  log: () => string;
  stop: () => Promise<void>;
}

export async function simulate(app: string, maestro: string): Promise<Simulated> {
  const inItsPlace = fileURLToPath(new URL("apksim", import.meta.url));
  const flows = fileURLToPath(new URL("flows", import.meta.url));
  const client = join(await realpath(maestro), "../../lib/maestro-client.jar");
  const running = spawn("apksim", ["maestro", "--client", client, app, flows], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PATH: `${inItsPlace}${delimiter}${process.env.PATH}`,
      // `apksim maestro` has no option for it.
      JAVA_TOOL_OPTIONS: `${process.env.JAVA_TOOL_OPTIONS ?? ""} -Dapksim.control=${CONTROL_PORT}`,
      // Has it pass on what the app logs.
      APKSIM_LOGCAT: "1",
    },
  });
  let log = "";
  for (const output of [running.stdout, running.stderr])
    output.on("data", (chunk) => {
      log += chunk;
    });
  try {
    return { name: await nameOf(running), log: () => log, stop: () => stop(running) };
  } catch (error) {
    await stop(running);
    throw new Error(`apksim didn't start\n${log}`, { cause: error });
  }
}

function nameOf(running: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    let said = "";
    running.stdout?.on("data", (chunk) => {
      said += chunk;
      const name = /^phone: (\S+)$/m.exec(said)?.[1];
      if (name) resolve(name);
    });
    running.on("error", reject);
    running.on("exit", (code) => reject(new Error(`It ended with ${code}`)));
  });
}

async function stop(running: ChildProcess) {
  if (running.pid === undefined || running.exitCode !== null || running.signalCode !== null) return;
  const ended = once(running, "exit");
  running.kill();
  await ended;
}

/** The page that the app just had its phone open in a browser, which apksim doesn't have. */
export function pageOpened(): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(CONTROL_PORT, "127.0.0.1");
    let said = "";
    socket.setTimeout(30_000, () => socket.destroy(new Error("The app opened no page")));
    socket.on("error", reject);
    socket.on("close", () => reject(new Error("The app ended before it opened a page")));
    socket.on("data", (chunk) => {
      said += chunk;
      const page = /^o (http\S+).*\n/m.exec(said)?.[1];
      if (!page) return;
      resolve(page);
      socket.destroy();
    });
    // It also tells of pages from up to 30 seconds ago.
    socket.write("hostwatch\n");
  });
}
