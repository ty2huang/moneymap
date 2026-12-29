# MoneyMap for Android

An [Expo](https://docs.expo.dev) app. It signs people in and opens the household's records straight from the home computer, with the same code as the web app, from `packages/client`.

It does most of what the web app does. The main things it doesn't have are creating a household, the Getting started list, pasting rows from a bank's export, undoing changes, seeing where others are working, charting categories over time, searching accounts and categories, the net of all accounts without assets, and saving how categories are sorted as the household's order.

It's built and tested for iPhones too, but they aren't supported for now, so nothing waits for them. Putting it on a real iPhone still needs an Apple developer account, a way to publish it, and a test with a real Google account. iPhones also show only one sheet at a time over a page, so the question about a new device, which can come up anywhere, has to be tried while other sheets and pages are open.

## Run it

You need an Android emulator or phone and [Android Studio](https://docs.expo.dev/workflow/android-studio-emulator/), or a Mac with Xcode. `pnpm dev:cloud` at the repository's root starts a cloud and a home server on your computer, see [apps/cloud](../cloud/README.md). Then, in this folder:

```
MONEYMAP_CLOUD=http://localhost:5173 pnpm expo run:android
MONEYMAP_CLOUD=http://localhost:5173 pnpm expo run:ios
```

Create and pair a household in the web app first. On Android, forward both the cloud port and the home server's records port. The server picks a free port each time it starts. In the browser's developer tools, open Network, reload the household and find the WebSocket at `ws://127.0.0.1:PORT/ws`. Substitute that number for `PORT` below. Port 47822 serves the setup page.

```
adb reverse tcp:5173 tcp:5173
adb reverse tcp:PORT tcp:PORT
```

Sign in on the phone with the **same Google account** you used in the browser. If the phone asks for approval, enter the [code it shows](../../docs/encryption.md#approve-or-remove-a-device) in the browser. To test a different account, [invite it to the household](../../docs/encryption.md#join-a-household).

The folders `android` and `ios` are generated from `app.config.ts`, so don't change anything in them.

| Setting when it's built | What it is                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `MONEYMAP_CLOUD`        | Where the web app and the cloud are                                                              |
| `MONEYMAP_EDITION`      | `release` for the real app. Otherwise it's MoneyMap Staging, which has its own id, icon and data |
| `MONEYMAP_BUILD`        | A number that has to go up with every build that people install                                  |

## Test it

`pnpm e2e:phone`, at the root, taps through the app in an emulator or simulator while the web app, the cloud and a home server run on the same computer. It needs [Maestro](https://maestro.dev), and `MONEYMAP_APP` has to be the path of an `.apk` or `.app` that was built with `MONEYMAP_CLOUD=http://localhost:5175`.

With `MONEYMAP_PHONE=apksim`, an `.apk` for x86_64 runs in [apksim](https://github.com/aglose/apksim) instead of an emulator. That takes far less time and memory, but isn't quite Android: it has no Chrome, so the test follows the sign-in link itself. It needs `apksim` and `adb` on the `PATH`, and Python with `grpcio`.

On GitHub, every pull request that changes the app [tests it in apksim](../../.github/workflows/android.yml), and so does every merge that changes the app, the web app, the cloud or the server. If a pull request only changes the app's TypeScript, the new code [goes into an app that was built before](../../.github/actions/android-app/reuse.sh), which is faster and makes the same app. The label `phones` on a pull request also starts the test in an [Android emulator](../../.github/workflows/android-emulator.yml), and `iphone` in an [iPhone simulator](../../.github/workflows/iphone.yml). To start one of these again, remove its label and add it again. All of them keep the screenshots. The iPhone's only shows if the app still works there. GitHub often has no Mac free for it, least of all on weekdays.

## Try it on staging

Every merge into `main` that changes the app puts a new [`MoneyMap-Staging.apk`](https://github.com/ty2huang/moneymap/releases/download/staging/MoneyMap-Staging.apk) online, for phones with Android 7 or later. Opening it on the phone installs or updates the app. It only connects to staging. Staging's download page links to it, and offers it first on an Android phone.

**It's signed with Android's debug key**, which everyone has, so anyone could make an "update" to it. That's fine for made-up records, but the real app needs a key of its own. Until it has one, builds with `MONEYMAP_EDITION=release` aren't signed, and phones refuse them.
