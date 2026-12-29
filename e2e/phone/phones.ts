import { execFile } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { pageOpened, type Simulated, simulate } from "./apksim.ts";

// The cloud's front door runs in this process, so nothing here can wait for a program without letting it go on.
async function run(command: string, args: string[], cwd?: string) {
  try {
    return (await promisify(execFile)(command, args, { cwd, maxBuffer: 2 ** 26 })).stdout;
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`${command} ${args.join(" ")} failed\n${stdout}\n${stderr}`, { cause: error });
  }
}

// Node only starts Windows' batch files through a shell.
const maestro = (args: string[], cwd?: string) =>
  process.platform === "win32"
    ? run("cmd.exe", ["/d", "/c", "maestro.bat", ...args], cwd)
    : run("maestro", args, cwd);

const adb = (...args: string[]) => run("adb", args);

interface Phone {
  install: (app: string) => Promise<unknown>;
  // Which phone Maestro uses, if there could be more than one.
  name?: () => Promise<string>;
  // Has the phone find these ports of this computer at its own "localhost".
  share: (ports: readonly number[]) => Promise<void>;
  // Has the phone end the app while another one is on screen, as it does when it needs the memory. Left out where the
  // browser for signing in is a part of the app.
  endInBack?: (app: string) => Promise<unknown>;
  // For a phone that has no browser to sign in with: gives the page that the app opened, and opens a link in the app.
  withoutBrowser?: {
    pageOpened: () => Promise<string>;
    openLink: (link: string) => Promise<unknown>;
  };
  // Ends what install started.
  stop?: () => Promise<unknown>;
  maestroOptions: string[];
  // What it logged about apps that crashed or stopped answering.
  problems: () => Promise<string>;
}

let simulated: Simulated | undefined;
async function nameInApksim() {
  if (!simulated) throw new Error("The app isn't installed yet");
  return simulated.name;
}

const PHONES: Record<string, Phone> = {
  android: {
    async install(app) {
      await adb("install", "-r", app);
      // Without this, Chrome asks about its own set-up before it shows the page to sign in.
      const flags = "_ --disable-fre --no-first-run --no-default-browser-check";
      await adb("shell", `echo "${flags}" > /data/local/tmp/chrome-command-line`);
      await adb("shell", "am", "set-debug-app", "--persistent", "com.android.chrome");
      // An emulator that has just started can be so slow that Android puts "System UI isn't responding" over the app.
      await adb("shell", "settings", "put", "global", "hide_error_dialogs", "1");
      // That leaves one that's already there.
      const close = "android.intent.action.CLOSE_SYSTEM_DIALOGS";
      await adb("shell", "am", "broadcast", "-a", close);
    },
    async share(ports) {
      for (const port of ports) await adb("reverse", `tcp:${port}`, `tcp:${port}`);
    },
    async endInBack(app) {
      const isRunning = () =>
        adb("shell", "pidof", app).then(
          () => true,
          () => false,
        );
      // Android doesn't end an app that has only just left the screen.
      for (let i = 0; i < 20 && (await isRunning()); i++) {
        await adb("shell", "am", "kill", app);
        await setTimeout(1000);
      }
      if (await isRunning()) throw new Error("Android didn't end the app");
    },
    maestroOptions: [],
    problems: () =>
      adb("logcat", "-d", "-s", "ActivityManager:E", "AndroidRuntime:E", "ReactNativeJS:V"),
  },
  apksim: {
    async install(app) {
      simulated = simulate(app, (await run("which", ["maestro"])).trim());
      await simulated.name;
    },
    name: nameInApksim,
    // The app uses this computer's network.
    share: async () => {},
    endInBack: async (app) => adb("-s", await nameInApksim(), "shell", "am", "kill", app),
    withoutBrowser: {
      pageOpened,
      openLink: async (link) =>
        adb(
          ...["-s", await nameInApksim(), "shell"],
          `am start -a android.intent.action.VIEW -d '${link}'`,
        ),
    },
    stop: async () => simulated?.stop(),
    maestroOptions: [],
    problems: async () => simulated?.log() ?? "",
  },
  ios: {
    install: (app) => run("xcrun", ["simctl", "install", "booted", app]),
    // A simulator already uses this computer's network.
    share: async () => {},
    // Starting the driver can take minutes, so every flow uses the same one.
    maestroOptions: ["--no-reinstall-driver"],
    problems: () =>
      run("xcrun", [
        ...["simctl", "spawn", "booted", "log", "show", "--last", "5m", "--style", "compact"],
        ...[
          "--predicate",
          'process == "MoneyMapStaging" AND (messageType == error OR messageType == fault)',
        ],
      ]),
  },
};

export function phoneFor(project: string): Phone {
  const phone = PHONES[project];
  if (!phone) throw new Error(`There's no phone called ${project}`);
  return phone;
}

const deviceOption = async (phone: Phone) => (phone.name ? ["--device", await phone.name()] : []);

const onScreen = async (phone: Phone) =>
  maestro([...(await deviceOption(phone)), "hierarchy", "--compact", ...phone.maestroOptions]);

/** While the phone waits to be approved. */
export async function codeOnPhone(phone: Phone): Promise<string> {
  const seen = await onScreen(phone);
  const code = /Code ((?:\d ){5}\d)/.exec(seen)?.[1];
  if (!code) throw new Error(`The phone shows no code:\n${seen}`);
  return code.replaceAll(" ", "");
}

// Its screenshots, and what it saw if it fails, go to the folder.
export async function play(
  phone: Phone,
  flow: string,
  folder: string,
  values: Record<string, string> = {},
) {
  const file = fileURLToPath(new URL(`flows/${flow}.yaml`, import.meta.url));
  try {
    const env = Object.entries(values).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
    const options = [...phone.maestroOptions, "--test-output-dir", folder, ...env];
    await maestro([...(await deviceOption(phone)), "test", ...options, file], folder);
  } catch (error) {
    const seen = await onScreen(phone).catch(String);
    const problems = await phone.problems().catch(String);
    throw new Error(
      `${(error as Error).message}\nOn the screen:\n${seen}\nLogged:\n${problems.slice(-10_000)}`,
    );
  }
}
