# MoneyMap Server's desktop app

A window onto the [MoneyMap Server](../README.md) that runs in the background on the same computer. It shows the pairing code, sets where and when backups are made, restores them, and lets an owner who lost their devices back in. If there's no server yet, it installs the `moneymap-server` next to it.

On Windows it also has an icon in the taskbar, from when someone signs in, which shows if the server is running, stopped or needs attention. Its menu stops and starts the server. Closing the window or hiding the icon doesn't stop anything. After an update, the app replaces itself with the new one once its window is closed.

It never runs a server itself, and the server doesn't need it: the command line does the same.

It's made with [Wails](https://v3.wails.io), which shows a web page in the system's own web view. That lets it share the server's Go code for reaching it, and the web app's components and styles, in a program of about 15 MB.

## Build it

It has to be built on the system it's for:

```
pnpm --filter @moneymap/server-desktop build:app 1.2.3
```

The result is in `bin`. Without a version, it's `0.0.0`.

| System  | To build it                                             | To run it                                                                                 |
| ------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Windows | Nothing more                                            | [WebView2](https://developer.microsoft.com/microsoft-edge/webview2), which Windows 11 has |
| Linux   | `libgtk-4-dev`, `libwebkitgtk-6.0-dev` and a C compiler | `libgtk-4-1` and `libwebkitgtk-6.0-4`, which Ubuntu 24.04 and Debian 13 or later have     |

To try it with made-up records on Linux, run these commands in separate terminals, both in `apps/server`. The server stays in the foreground.

```
go run ./cmd/moneymap-server run -local -sample -data /tmp/try -addr 127.0.0.1:47890
desktop/bin/moneymap-server-desktop -data /tmp/try
```

That leaves an installed server and its app alone, and works while they run.

Ubuntu 24.04 and newer only let the installed app open, because its package has an AppArmor profile. For one that you built, use a test machine if you need to run `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`. This relaxes the restriction system-wide until reboot.

## Test it

| Command             | What it does                                                                         |
| ------------------- | ------------------------------------------------------------------------------------ |
| `pnpm test`         | Tests the page                                                                       |
| `pnpm check:app`    | Checks and tests the Go code. It needs what building needs, so `pnpm check` skips it |
| `pnpm test:windows` | On Windows, uses the app with a real server and made-up records                      |

`packaging` has the icons, the Linux menu entry and what Windows shows about the program. The staging app has icons of its own, so that nobody mistakes it for the real one. `go run ./packaging/icons` draws the `.ico` files, so change it along with the `icon.svg` files. In `winres.json` the icon has to be number 3, because that’s the one Wails gives the window.
