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
| `MONEYMAP_VERSION`      | The version that people see                                                                      |
| `MONEYMAP_BUILD`        | A number that has to go up with every build that people install                                  |

## Test it

`pnpm e2e:phone`, at the root, taps through the app in an emulator or simulator while the web app, the cloud and a home server run on the same computer. It needs [Maestro](https://maestro.dev), and `MONEYMAP_APP` has to be the path of an `.apk` or `.app` that was built with `MONEYMAP_CLOUD=http://localhost:5175`.

With `MONEYMAP_PHONE=apksim`, an `.apk` for x86_64 runs in [apksim](https://github.com/aglose/apksim) instead of an emulator. That takes far less time and memory, but isn't quite Android: it has no Chrome, so the test follows the sign-in link itself. It needs `apksim` and `adb` on the `PATH`, and Python with `grpcio`.

On GitHub, every pull request that changes the app [tests it in apksim](../../.github/workflows/android.yml), and so does every merge that changes the app, the web app, the cloud or the server. If a pull request only changes the app's TypeScript, the new code [goes into an app that was built before](../../.github/actions/android-app/reuse.sh), which is faster and makes the same app. The label `phones` on a pull request also starts the test in an [Android emulator](../../.github/workflows/android-emulator.yml), and `iphone` in an [iPhone simulator](../../.github/workflows/iphone.yml). To start one of these again, remove its label and add it again. All of them keep the screenshots. The iPhone's only shows if the app still works there. GitHub often has no Mac free for it, least of all on weekdays.

## Try it on staging

Every merge into `main` that changes the app puts a new [`MoneyMap-Staging.apk`](https://github.com/ty2huang/moneymap/releases/download/staging/MoneyMap-Staging.apk) online, for phones with Android 7 or later. Opening it on the phone installs or updates the app. It only connects to staging. Staging's download page links to it, and offers it first on an Android phone.

**It's signed with Android's debug key**, which everyone has, so anyone could make an "update" to it. That's fine for made-up records, but the real app has [a key of its own](#the-signing-key).

## Release it

To release the app, merge a pull request that only changes `apps/mobile/VERSION`, to a version such as `1.2.3`, and approve the release. That releases everything merged so far for the app. The first one adds the file, and has to release the web app and the cloud too, because the app can't sign in with the ones before.

If the pull request also changes `apps/web/VERSION`, one approval [releases the web app and the cloud](../cloud/README.md#put-it-online) too, and they go first. Do that if the app needs something new from them. The versions don't have to be the same.

- **The pull request** tests the app in an Android emulator with the newest released server, like the label `phones` does. For the app alone, that's with the web app and the cloud that are online. It also builds the real app, signs it with a key that's only for the test, and checks that it starts. It fails until `ANDROID_CERTIFICATE` is stored, but can't see if the key itself is. Only merge it once it passes, and nothing was merged or released since.
- **After the approval**, the app is signed first, so that a wrong key stops everything before it's online, and published last.
- **If only publishing the app fails**, the web app and the cloud stay online. Re-run the failed job.

Phones get it from the download page, which links to [`MoneyMap.apk`](https://github.com/ty2huang/moneymap/releases/download/android/MoneyMap.apk) in the release `android`. It doesn't update itself: people open the download page on the phone and install the new one over it. Phones refuse an older one, so undo a problem with a newer version.

### The signing key

Phones only install an update that's signed with the same key as the app they have. Make the key once, on your own computer, in a terminal with [OpenSSL](https://openssl-library.org). Macs and most Linux computers have it, and on Windows, Git Bash does.

1. Make the file `moneymap-android.pem`, which has the key and its certificate:

   ```
   MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:4096 -sha256 -days 10000 -nodes -subj "/CN=MoneyMap" -keyout moneymap-android.pem -out moneymap-android.pem
   ```

2. Show its fingerprint, which isn't secret:

   ```
   openssl x509 -in moneymap-android.pem -noout -fingerprint -sha256
   ```

3. Save the file in two safe places, such as a password manager and a USB drive that's kept somewhere else.
4. On GitHub, under Settings > Environments > `web-release`, add the secret `ANDROID_SIGNING_KEY` with everything in the file.
5. Under Settings > Secrets and variables > Actions > Variables, add the repository variable `ANDROID_CERTIFICATE` with the line from step 2.
6. Delete the file from the computer.

**If the key is lost**, nobody can update the app. Everyone has to uninstall it, install one that's signed with a new key, sign in again and have the phone approved again. The records are safe on the home computer, but edits that a phone hasn't sent yet are gone. GitHub never shows a secret again, so only the copies from step 3 can bring it back.

**If someone else gets it**, they can make an "update" that phones accept. Make a new key then, which means the same for everyone as losing it.

After changing the key, or the cloud's address, release the app again.
