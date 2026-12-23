# Installers

What people download to install MoneyMap Server. The download page is in `apps/web/src/download`, and is online at `/download`.

| File                                            | What it is                                                 |
| ----------------------------------------------- | ---------------------------------------------------------- |
| `install.ps1`, `install.sh`                     | Download the program, check it and install it as a service |
| `moneymap-server-windows-amd64.zip`             | The program for Windows. Also runs on Windows 11 on ARM    |
| `moneymap-server-linux-<amd64 or arm64>.tar.gz` | The program for Linux                                      |
| `SHA256SUMS`                                    | The checksums of the others                                |

The names have no version in them, because the download page links to the newest release by name. Changing one breaks the page until the next release.

None of it is signed with a certificate, so Windows warns about downloads opened by hand.

## Release a new version

Start the [Release workflow](../.github/workflows/release.yml) on `main` with a version such as `1.2.3`. It builds the files, installs, updates and uninstalls them on GitHub's Windows and Linux computers, and only then publishes them.

It looks up the cloud's address the way the Deploy workflow does, and builds it into the program. Anyone can read it from there. Servers keep that address until they're updated, so people have to update before it can change.

On pull requests the same workflow only builds and tests.

## Try it on your computer

`build.sh` needs Go, on Linux:

```
installers/build.sh 0.0.1 https://example.com /tmp/release
MONEYMAP_DOWNLOADS=file:///tmp/release sh installers/install.sh
```

The tests in `test` install MoneyMap Server for real, so don't run them on a computer that already has it.
