# Set up MoneyMap Server

MoneyMap Server keeps your household's records on a computer at home, and lets your household reach them from anywhere. Pick a computer that is always on and online, and never leaves your home Wi-Fi. Check that it's set to your time zone, because that decides what day it is for your household.

## Install it

The files are under **Downloads** on MoneyMap's website, and on [the latest release](https://github.com/ty2huang/moneymap/releases/latest) here on GitHub.

**Windows 10 or 11.** Download and open `MoneyMap-Server-Setup.exe`. If Windows warns you, choose **More info**, then **Run anyway** ([why?](#why-windows-warns-you)).

**Ubuntu 24.04, Debian 13, or newer.** Download and install `moneymap-server-linux-amd64.deb`, or `moneymap-server-linux-arm64.deb` on an ARM computer. Then open MoneyMap Server from your apps and choose **Set up MoneyMap Server**.

**Windows without the desktop app.** Right-click the Start button, choose **Terminal (Admin)** or **PowerShell (Admin)**, and paste this:

```
irm https://github.com/ty2huang/moneymap/releases/latest/download/install.ps1 | iex
```

**Linux without the desktop app.** Works on any x64 or ARM64 system with systemd, including Raspberry Pi OS. Paste this in a terminal, without sudo:

```
curl -fsSL https://github.com/ty2huang/moneymap/releases/latest/download/install.sh | sh
```

## Connect it to your household

1. **Get the pairing code.** The desktop app shows it, and so does http://localhost:47821 on the same computer. Without a screen, run `moneymap-server status`.
2. **Sign in** to the MoneyMap web app in a browser on any device.
3. **Create your household**, and type the pairing code when it asks for it.
4. **Set up backups.** Your records are only on that computer, so choose a folder on another drive in the desktop app, or run `moneymap-server backup folder "FOLDER"`. By default the server checks at 3 AM in that computer's time zone and backs up changed records. To make the first copy after saving records, run `moneymap-server backup now`.
5. **Save your recovery key** somewhere other than that computer. It's in the desktop app, or run `moneymap-server backup key`. Without it, nobody can open your backups, not even you.

## Move to another computer

Install MoneyMap Server on the new computer. On the Household page, choose **Move to another computer** and enter the new computer's pairing code. The new computer then shows another code. Enter it on the same page to let the old computer send its records. If a phone doesn't ask for it, update the app or use the web app. Leave both computers on until the move finishes.

MoneyMap copies your current records and tries to make a verified backup in the new computer's local `backups` folder. The move can finish while that backup is still pending. If the server is busy or the backup fails, it reports the problem and tries again. Run `moneymap-server status` to check for problems and `moneymap-server backup list` to confirm the new backup is there.

Your backup history stays behind. Save the new computer's recovery key and choose where to keep scheduled backups. To restore an older backup later, keep its file and original key.

If the new computer had this household before and says that it can't reach the old one although both are online, install the newest MoneyMap Server on the old one. Then cancel the move, open the household once with the web app, and start again.

If the old computer is lost, move without its records, then restore a backup on the new computer.

## Restore a backup

Restoring replaces the household's current records. Run these commands on the paired computer while MoneyMap Server is running. On Windows, sign in with a local administrator account. On Linux, use the account running the service. Household ownership alone doesn't give you access to these commands.

1. Run `moneymap-server backup list` to find backups for the current household. Backups from a deleted household won't appear. If a file is missing, check both the backup folder you chose and the `backups` folder inside the old server's data folder. The server puts copies it makes before updates and restores in that second folder, even if you chose another one for scheduled backups.
2. Run `moneymap-server backup restore "FILE"` with the backup's original full path in quotes. The server opens the file. On Windows, if access is denied, the command tries to grant the service account read access and retries if that succeeds.
3. If the server still can't read the file, copy it to an available folder the service account can read, such as `backups` in the current server's data folder. Run the restore command again with the copy's full path.
4. If prompted, enter the recovery key used to make that backup. You need it whenever the file belongs to another household. Check the account and transaction counts before confirming the restore. The key you enter only opens that file. Save this computer's recovery key for future backups.

If you run either command as root on Linux, append `-data "FOLDER"` with the service account's data folder. See [how the server handles backups](../apps/server/README.md#backups).

## Update it

MoneyMap Server updates itself. It waits until nobody is using MoneyMap, but no longer than a day. It backs up your records, and goes back to the old version if the new one doesn't work. To update right away, choose **Update now** in the desktop app or on MoneyMap's Household page, or run `moneymap-server update`.

Version 0.2.0 and older can't do that yet. Download and install it again, or run the same command again. Your records and the connection to your household stay as they are. [See what's new](https://github.com/ty2huang/moneymap/releases/latest).

If you used the command on Linux before and now installed the desktop app, run this once to switch the server to the new version:

```
/usr/lib/moneymap/moneymap-server install
```

## Uninstall it

- **With the desktop app:** uninstall it under Installed apps in Windows Settings, or with `sudo apt remove moneymap-server` on Linux.
- **Without it:** run `moneymap-server uninstall` in a new terminal. On Windows, open that as administrator.

Your records stay in `C:\ProgramData\MoneyMap` on Windows and `~/.local/share/moneymap` on Linux, in case you install it again.

### Delete your records too

This can't be undone. You'll see what will be deleted and when your last backup was made. The desktop app's settings and cache are deleted too, for all users on Windows. Backups in a folder you chose stay, but you need the original recovery key to open them. Save it first. If the folder is inside one that would be deleted, choose another backup folder before uninstalling.

- **Windows, with the desktop app:** choose **Delete them too** when the uninstaller asks about your records.
- **Linux, with the desktop app:** run `moneymap-server uninstall --delete-data`, and then `sudo apt purge moneymap-server`.
- **Without it:** run `moneymap-server uninstall --delete-data`.

To preview this from a terminal without changing anything, run `moneymap-server uninstall --delete-data --dry-run`. If deletion stops partway through, close the desktop app and run the uninstall again to finish. Reinstalling won't restore files left in a folder ending in `.deleting`.

Your household stays on MoneyMap until an owner deletes it on the Household page.

## Why Windows warns you

MoneyMap Server isn't signed with a paid certificate yet, so Windows doesn't know who made it and says that it "protected your PC". Only choose **Run anyway** if you got the file from MoneyMap's website or from [its releases on GitHub](https://github.com/ty2huang/moneymap/releases). The command downloads and runs a script, so check its source before running it.

If Smart App Control is on in Windows 11, it can block the program completely, with no way to allow only this one.

## Check that a download is genuine

The install commands compare the download with its published checksum by themselves. For a file you downloaded in the browser, compare it with the [list of SHA-256 checksums](https://github.com/ty2huang/moneymap/releases/latest/download/SHA256SUMS).

GitHub also records that each file was built from this repository. With [GitHub's command line program](https://cli.github.com), you can check that too:

```
gh attestation verify <file> --repo ty2huang/moneymap
```
