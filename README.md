# MoneyMap

A household expense tracker that keeps your financial records on your own home computer, and lets you reach them from anywhere.

MoneyMap is at an early stage, so expect it to change often.

## What's here

| Path                  | What it is                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `apps/web`            | The web app: React, TypeScript and Vite                                                                            |
| `apps/cloud`          | Signing in, households, and pairing them with a home computer: Cloudflare Workers. It never sees financial records |
| `apps/server`         | MoneyMap Server, which runs on the home computer: Go                                                               |
| `apps/server/desktop` | Its desktop app for Windows and Linux: Wails (Go) and React                                                        |
| `apps/mobile`         | [The Android app](apps/mobile/README.md), built with Expo and React Native                                         |
| `packages/contract`   | The API they share: Protocol Buffers, with generated Go and TypeScript                                             |
| `packages/client`     | What apps for people have in common: the encrypted connection, the records and the rules for changing them         |
| `e2e`                 | A test of the web app, cloud and server together, which can be of different versions                               |
| `installers`          | What people download to install MoneyMap Server, and how it's released                                             |

To install MoneyMap Server, see [docs/install.md](docs/install.md). How the records are encrypted on the way, and what that does and doesn't protect against, is in [docs/encryption.md](docs/encryption.md).

## Run it

You need [Node.js](https://nodejs.org) 22 (22.22.2 or later), 24 (24.15 or later) or 26 and later, [pnpm](https://pnpm.io/installation) and [Go](https://go.dev/dl/) 1.27 or later.

```
pnpm install
pnpm dev
```

Then open http://localhost:5173. The server listens on port 47822, on this computer only. An installed MoneyMap Server uses 47821, so both can run at once.

This picks who you are from a list instead of signing in. To try signing in and pairing, see [apps/cloud](apps/cloud/README.md).

## Other commands

| Command          | What it does                                                                      |
| ---------------- | --------------------------------------------------------------------------------- |
| `pnpm check`     | Runs lint, type checks, tests and builds. Run end-to-end tests separately         |
| `pnpm e2e`       | Tests the web app, cloud and server together in Chrome, which has to be installed |
| `pnpm e2e:phone` | The same for the phone app, see [apps/mobile](apps/mobile/README.md)              |
| `pnpm format`    | Applies Biome fixes and runs each package's format script                         |
| `pnpm generate`  | Regenerates the Go and TypeScript after a change to the contract                  |

## GitHub checks

- **Pull requests** test what they change and what uses it ([needed](.github/actions/needed/action.yml) decides): the phone app alone for a change to it, everything for the contract, and only formatting for docs. Tests on Windows are for the server and its desktop app. The phone app [has a test of its own too](apps/mobile/README.md#test-it). Changes to the [installers](installers/README.md) also try them, on the same computers as a release.
- **Merges** don't repeat the checks if the pull request's passed with exactly the same code. If `main` had moved on in between, or production got a new web app, they all run.
- **Release tests** run on every pull request that changes a part, so that a release never is the first to run them. For the server, that's installing, updating and uninstalling it on all the systems it supports, and using it with the web app that's online. For the web app and the cloud, it's using them with the newest released server. For the Android app, it's building the real one. Only the Android emulator waits for the release, because it takes a lot, and apksim already does the same test. That's also where the real Android app first starts. If it doesn't, nothing is published.

## Release

On GitHub, open Actions > [Release MoneyMap](https://github.com/ty2huang/moneymap/actions/workflows/release.yml), choose **Run workflow** on `main`, and type a version such as `1.2.3`, higher than the one before. That's the approval too: if all tests pass, everything is published without asking again.

1. It takes the last commit on `main`, waits until that was on staging, and finds out which parts changed since they were last released. The run's page lists them. A part with the same code stays as it is, so a change to the web app doesn't restart people's home servers.
2. It builds and tests those parts. If a test fails, nothing is published.
3. It publishes the [server](installers/README.md#releases), then the [web app and the cloud](apps/cloud/README.md#put-it-online), then the [Android app](apps/mobile/README.md#release-it).
4. It tags the commit with the version. A new server needs the tag for its files, so then that already happens in step 3.

- **If a job fails**, nothing after it is published. If something outside the code made it fail, re-run the failed jobs: what's already published isn't published again. Otherwise merge a fix and start a release with the next version.
- **Don't merge changes to the workflows until it's done.** GitHub doesn't let a workflow tag a commit whose workflows differ from the ones on `main`. It checks that right before publishing, and then says to start again.
- **To publish a part whose code is the same**, such as after changing a key or the cloud's address, tick the box for that. It publishes all of them.
- **To undo a release**, revert what's wrong and release that. The web app and the cloud can also [go back sooner](apps/cloud/README.md#go-back).

This repository is public. Never commit real financial records, not even as sample data or in a screenshot.
