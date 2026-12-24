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

All of them leave the service to `moneymap-server install` and `uninstall`, so a computer only ever has one server, and people can switch between them.

The names have no version in them, because the download page links to the newest release by name. Changing one breaks the page until the next release.

None of it is signed with a certificate, so Windows warns about downloads opened by hand.

## Release a new version

Merge a pull request that only changes `apps/server/VERSION`, to a version such as `1.2.3`. That releases everything merged so far, with the workflow [Release the server](../.github/workflows/release.yml). Once the commit has been on staging, it builds the files, installs, updates and uninstalls them on GitHub's Windows and Linux computers, and tests the server with the web app that's online. Only then, and once it's approved, it publishes them.

If something outside the code made it fail, re-run its failed jobs. Otherwise merge the fix, and then the next version. It only starts once the failed release is done, so reject that if it's still waiting for approval.

Don't merge changes to the workflows before a release is approved. GitHub would refuse to publish it, and you'd need the next version.

**Installed servers then update to that release by themselves, usually within a day**, so start with a release that you've tried. A server that's off does it later, and one where it failed 3 times only tries again when someone asks it to.

- **The signing key** is the environment's secret `UPDATE_SIGNING_KEY`, an Ed25519 key that only approved runs on `main` can use. Servers only install what it signed. If it's lost, they can't update anymore, and everyone has to install the next version by hand. To replace it, first release a version that has both public keys in `internal/release`, still signed with the old one. Give servers weeks to install it before you sign with the new key, because those that missed it have to be updated by hand.
- **Never delete or change a published release.** Servers download the version they have, to go back to if the new one doesn't work, and don't update without it.
- **Servers from 0.2.0 and before** don't update themselves.

Release a server a few days before the web app that needs it, so that people's servers have time to update. How to release the web app is in [apps/cloud](../apps/cloud/README.md#put-it-online).

It looks up the cloud's address the way the web app's release does, and builds it into the server. Anyone can read it from there. The servers in the tests connect to the real cloud for a moment, without being paired. Servers keep that address until they're updated, so they have to update before it can change.

On pull requests that change this folder or the workflow, it only builds and tests, with a made-up address. Other changes, such as to the server, are first tested with the installers when a release starts. A failure there publishes nothing.

## Try it on your computer

`build.sh` needs Go, on Linux:

```
installers/build.sh 0.0.1 https://example.com /tmp/release
MONEYMAP_DOWNLOADS=file:///tmp/release sh installers/install.sh
```

The tests in `test` install MoneyMap Server for real, so don't run them on a computer that already has it.

The update tests, `updates.sh` and `updates.ps1`, start from an old version that was built to look for releases on the computer itself and to trust a key made for the test. It updates itself, goes back from a version that doesn't start, and recovers when the updater is killed halfway.
