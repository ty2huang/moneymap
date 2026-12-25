# MoneyMap for Android and iPhone

An [Expo](https://docs.expo.dev) app. It signs people in and opens the household's records straight from the home computer, with the same code as the web app, from `packages/client`.

It can't do everything that the web app can yet: it shows the overview, transactions and accounts, and adds and changes them. People create a household in the web app.

## Run it

You need an Android emulator or phone and [Android Studio](https://docs.expo.dev/workflow/android-studio-emulator/), or a Mac with Xcode. `pnpm dev:cloud` at the repository's root starts a cloud and a home server on your computer, see [apps/cloud](../cloud/README.md). Then, in this folder:

```
MONEYMAP_CLOUD=http://localhost:5173 pnpm expo run:android
MONEYMAP_CLOUD=http://localhost:5173 pnpm expo run:ios
```

An Android phone or emulator also needs `adb reverse tcp:5173 tcp:5173` to find your computer.

The folders `android` and `ios` are generated from `app.config.ts`, so don't change anything in them.

| Setting when it's built | What it is                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `MONEYMAP_CLOUD`        | Where the web app and the cloud are                                                              |
| `MONEYMAP_EDITION`      | `release` for the real app. Otherwise it's MoneyMap Staging, which has its own id, icon and data |
| `MONEYMAP_BUILD`        | A number that has to go up with every build that people install                                  |

## Test it

`pnpm e2e:phone`, at the root, taps through the app in an emulator or simulator while the web app, the cloud and a home server run on the same computer. It needs [Maestro](https://maestro.dev), and `MONEYMAP_APP` has to be the path of an `.apk` or `.app` that was built with `MONEYMAP_CLOUD=http://localhost:5175`. GitHub keeps the screenshots of both:

- The workflow [Android app](../../.github/workflows/android.yml) does it for each push to a pull request that could change the app.
- The workflow [iPhone app](../../.github/workflows/iphone.yml) does it when someone adds the label `iphone` to a pull request, and again when it's removed and added. Do that before merging a change to the app, in the evening or on a weekend: at other times GitHub often has no Mac free.

## Try it on staging

Every merge into `main` that gets to staging puts a new [`MoneyMap-Staging.apk`](https://github.com/ty2huang/moneymap/releases/download/staging/MoneyMap-Staging.apk) online, for Android phones from about 2017 on. Opening it on the phone installs or updates the app. It only connects to staging.

**It's signed with Android's debug key**, which everyone has, so anyone could make an "update" to it. That's fine for made-up records, but the real app needs a key of its own. Until it has one, builds with `MONEYMAP_EDITION=release` aren't signed, and phones refuse them.
