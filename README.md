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
- **Releases** test the installers on all the systems they support, before and after their pull request is merged.

This repository is public. Never commit real financial records, not even as sample data or in a screenshot.
