import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// The cloud's front door runs in this process, so nothing here can wait for a program without letting it go on.
async function run(command: string, args: string[], cwd?: string) {
  try {
    await promisify(execFile)(command, args, { cwd, maxBuffer: 2 ** 26 });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`${command} ${args.join(" ")} failed\n${stdout}\n${stderr}`, { cause: error });
  }
}

const adb = (...args: string[]) => run("adb", args);

interface Phone {
  install: (app: string) => Promise<void>;
  // Has the phone find these ports of this computer at its own "localhost".
  share: (ports: readonly number[]) => Promise<void>;
  maestroOptions: string[];
}

const PHONES: Record<string, Phone> = {
  android: {
    async install(app) {
      await adb("install", "-r", app);
      // Without this, Chrome asks about its own set-up before it shows the page to sign in.
      const flags = "_ --disable-fre --no-first-run --no-default-browser-check";
      await adb("shell", `echo "${flags}" > /data/local/tmp/chrome-command-line`);
      await adb("shell", "am", "set-debug-app", "--persistent", "com.android.chrome");
    },
    async share(ports) {
      for (const port of ports) await adb("reverse", `tcp:${port}`, `tcp:${port}`);
    },
    maestroOptions: [],
  },
  ios: {
    install: (app) => run("xcrun", ["simctl", "install", "booted", app]),
    // A simulator already uses this computer's network.
    share: async () => {},
    // Starting the driver can take minutes, so every flow uses the same one.
    maestroOptions: ["--no-reinstall-driver"],
  },
};

export function phoneFor(project: string): Phone {
  const phone = PHONES[project];
  if (!phone) throw new Error(`There's no phone called ${project}`);
  return phone;
}

// Its screenshots, and what it saw if it fails, go to the folder.
export const play = (phone: Phone, flow: string, folder: string) =>
  run(
    "maestro",
    [
      "test",
      ...phone.maestroOptions,
      "--test-output-dir",
      folder,
      fileURLToPath(new URL(`flows/${flow}.yaml`, import.meta.url)),
    ],
    folder,
  );
