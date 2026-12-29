# Installers

What people download to install MoneyMap Server. The download page is in `apps/web/src/download`, and is online at `/download`. It links to [the setup guide](../docs/install.md).

| File                                            | What it is                                                           |
| ----------------------------------------------- | -------------------------------------------------------------------- |
| `MoneyMap-Server-Setup.exe`                     | The server and its desktop app for Windows. From `windows/setup.iss` |
| `moneymap-server-linux-<amd64 or arm64>.deb`    | The same for Ubuntu 24.04, Debian 13 and newer. From `linux`         |
| `install.ps1`, `install.sh`                     | Download only the server, check it and install it as a service       |
| `moneymap-server-windows-amd64.zip`             | What `install.ps1` downloads. Also runs on Windows 11 on ARM         |
| `moneymap-server-linux-<amd64 or arm64>.tar.gz` | What `install.sh` downloads                                          |
| `SHA256SUMS`                                    | The checksums of the others                                          |
| `moneymap-server-update.json`                   | The version and checksums, signed. What servers read to update       |

All of them leave the service to `moneymap-server install` and `uninstall`, so switching installers for the same edition reuses its service. The [staging edition](#the-staging-server) has a separate service.

Uninstalling keeps the records, unless someone chooses in the Windows uninstaller to delete them, or runs `moneymap-server uninstall --delete-data`. A silent uninstall and removing the Linux package never delete them.

The names have no version in them, because the download page links to the newest release by name. Changing one breaks the page until the next release.

None of it is signed with a certificate, so Windows warns about downloads opened by hand.

## Release a new version

Merge a pull request that only changes `apps/server/VERSION`, to a version such as `1.2.3`. That releases everything merged so far, with the workflow [Release the server](../.github/workflows/release.yml). Once the commit has been on staging, it builds the files, installs, updates and uninstalls them on GitHub's Windows and Linux computers, and tests the server with the web app that's online. Only then, and once it's approved, it publishes them.

If something outside the code made it fail, re-run its failed jobs. Otherwise merge the fix, and then the next version. It only starts once the failed release is done, so reject that if it's still waiting for approval.

Don't merge changes to the workflows before a release is approved. GitHub would refuse to publish it, and you'd need the next version.

**Installed servers then update to that release by themselves, usually within a day**, so start with a release that you've tried. A server that's off does it later, and one where it failed 3 times only tries again when someone asks it to.

- **The signing key** is the environment's secret `UPDATE_SIGNING_KEY`, an Ed25519 key that only approved runs on `main` can use. Servers only install what it signed. If it's lost, they can't update anymore, and everyone has to install the next version by hand. To replace it, first release a version that has both public keys in `internal/release`, still signed with the old one. Give servers weeks to install it before you sign with the new key, because those that missed it have to be updated by hand.
- **Never delete or change a published release.** (Staging builds are [cleaned up](#the-staging-server).) Servers download the version they have, to go back to if the new one doesn't work, and don't update without it.
- **Servers from 0.2.0 and before** don't update themselves.

Release a server a few days before the web app that needs it, so that people's servers have time to update. How to release the web app is in [apps/cloud](../apps/cloud/README.md#put-it-online).

It looks up the cloud's address the way the web app's release does, and builds it into the server. Anyone can read it from there. The servers in the tests connect to the real cloud for a moment, without being paired. Servers keep that address until they're updated, so they have to update before it can change. That's why they also get production's former address. [How to move the cloud](../apps/cloud/README.md#move-to-a-domain) has the order.

On pull requests that change this folder, the workflow or the version, it only builds and tests, on the same computers but with a made-up address. Most other changes are first tested with the installers in the next release's pull request, so only merge that once it passes, and nothing else was merged since.

## The staging server

MoneyMap Server (Staging) gets every merge into `main`, like the staging web app, and only connects to that. It can be installed beside the real server: it has its own service, port (47824), folders, desktop app and updater, all listed in `apps/server/internal/edition`. Its command is `moneymap-server-staging`.

To install the newest build:

- **Windows:** open [`MoneyMap-Server-Staging-Setup.exe`](https://github.com/ty2huang/moneymap/releases/download/staging/MoneyMap-Server-Staging-Setup.exe).
- **Ubuntu 24.04, Debian 13, or newer:** install the package for [x64](https://github.com/ty2huang/moneymap/releases/download/staging/moneymap-server-staging-linux-amd64.deb) or [ARM64](https://github.com/ty2huang/moneymap/releases/download/staging/moneymap-server-staging-linux-arm64.deb). Then open MoneyMap Server (Staging) from your apps and choose **Set up MoneyMap Server (Staging)**, or run `moneymap-server-staging install`.
- **Windows without the desktop app:** in PowerShell as administrator, run `irm https://github.com/ty2huang/moneymap/releases/download/staging/install.ps1 | iex`.
- **Linux without the desktop app:** run `curl -fsSL https://github.com/ty2huang/moneymap/releases/download/staging/install.sh | sh`.

From then on it looks for a new build every few minutes, and installs it within 10 minutes, even if someone is using it. The app shows the pairing code to type on the staging web app, and so does http://localhost:47824 on the same computer.

- **When there's a build:** the workflow [Staging](../.github/workflows/staging.yml) publishes one once the checks pass, if anything that goes into the server changed since the last. `staging/next-version.sh` has the list. The staging web app doesn't wait for it, so for some minutes that can need a newer server than there is.
- **Its version** is the one after the newest release, and a number that goes up with every build: `0.3.1-staging.4`, and after 0.4.0 is released, `0.4.1-staging.5`.
- **Apart from releases:** the builds are pre-releases on GitHub, which production's download page and real servers never look at. They're signed with a key of their own, the secret `UPDATE_SIGNING_KEY` of the environment `server-staging`, and neither server takes a version that the other's key signed. If it's lost, make a new one, put its public half in `internal/edition`, and install the next build by hand.
- **The pre-release `staging`** has a copy of the newest build. The servers look for its manifest there, and the staging web app links to its other files. Each run of the workflow puts it right if it isn't. It also has the [Android app](../apps/mobile/README.md#try-it-on-staging).
- **Old builds** are deleted after 30 days, except the newest 20. A server that was off for so long that its own build is gone has to be installed again. That keeps its records.

To try it, move a household to it from another server on staging, or create a new one.

## Try it on your computer

On Linux, `build.sh` needs Go, Bash, `tar`, `zip` and `sha256sum`. Run it from the repository root.

```
installers/build.sh 0.0.1 https://example.com /tmp/release
MONEYMAP_DOWNLOADS=file:///tmp/release sh /tmp/release/install.sh
```

The tests in `test` install MoneyMap Server for real, so don't run them on a computer that already has it.

`staging.sh` and `staging.ps1` install the staging server beside the real one, and check that neither changes the other. The workflow `staging-server.yml` runs them on pull requests that change what could mix them up.

The update tests, `updates.sh` and `updates.ps1`, start from an old version that was built to look for releases on the computer itself and to trust a key made for the test. It updates itself, goes back from a version that doesn't start, and recovers when the updater is killed halfway.
