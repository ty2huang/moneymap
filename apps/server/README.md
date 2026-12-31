# MoneyMap Server

Keeps one household's records in a SQLite file on the home computer, and serves them to its apps.

It runs in one of two ways:

- **Paired** with a household. It keeps a connection open to MoneyMap's cloud, which tells it who may connect, and people reach it through a Cloudflare Tunnel.
- **Local mode**, for development. Nobody signs in: anyone who can reach the server can see and change everything.

## Run it in local mode

`pnpm dev` starts it with made-up records on port 47822, on this computer only. To choose the options yourself, run this in `apps/server`:

```
go run ./cmd/moneymap-server run -local -sample
```

| Option       | What it does                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| `-local`     | Lets people in as one of three made-up members: Jordan (owner), Sam (editor) and Dev (viewer)          |
| `-sample`    | Fills an empty household with made-up accounts and records                                             |
| `-addr`      | Where to listen. `127.0.0.1:47821` unless you change it; `:47821` lets the rest of the network connect |
| `-web`       | A folder with the built web app, such as `../web/dist-local`, to serve it from the same address        |
| `-data`      | The folder for the records: `data` unless you change it. Delete it to start over                       |
| `-time-zone` | The household's time zone, instead of this computer's; only with `-local`                              |

Without `-sample`, a new household starts with the built-in categories and nothing else, so that you can set up your own accounts. Give it its own folder if `data` already has the made-up records. Git ignores everything in `data`:

```
cd apps/web
pnpm build:local
cd ../server
go run ./cmd/moneymap-server run -local -data data/own -addr 127.0.0.1:47822 -web ../web/dist-local
```

Then open http://localhost:47822.

To try it with two devices on your network:

```
cd apps/web
pnpm build:local
cd ../server
go run ./cmd/moneymap-server run -local -sample -addr :47821 -web ../web/dist-local
```

Then open `http://` + this computer's IP address + `:47821` on each.

## Pair it

```
go run ./cmd/moneymap-server run -cloud https://example.com
```

`-cloud` is the address where people open MoneyMap. Then open http://localhost:47821 on the same computer and follow it. `-no-tunnel` leaves out the tunnel, so that only browsers on this computer can connect. [apps/cloud](../cloud/README.md) says how to run a cloud of your own for development.

The data folder then has `server-key.pem`, which is how the cloud recognises this server, `channel-key.pem`, which apps encrypt to, and `assignment.json`, the household it was given. All are secret. The records are in `household-<id>.db`.

To move a household to another computer, an owner chooses "Move to another computer" on the Household page of the web or phone app and types the new computer's pairing code. The new computer then shows [another code](../../docs/encryption.md#move-to-another-computer), which an owner types on the same page to let the old one send its records. The new computer copies the records straight from the old one, encrypted like everything else, and the old one keeps its copy. If the new computer already had records of that household, they stay beside the copied ones, in a file whose name ends in `.before-move`. If the old computer is lost, the owner can move without its records, and restore a backup on the new computer afterwards.

## Who can connect

The cloud says who is in the household, and signs a token for each of them. Once the server knows a person's identity, that's no longer enough: they also need one of the devices on its list, which the devices sign themselves. [`identity.proto`](../../packages/contract/proto/moneymap/identity/v1/identity.proto) says how, and `internal/store/people.go` has the rules.

- The first owner whose app shows an identity is remembered. Until then, a token is enough for everyone. From then on, everyone needs an identity that the server knows.
- Everyone else gets in with an invite that an owner's app made, which works once. The owner's app then passes on the identity of whoever used it. Someone who lost all their devices gets a new identity known the same way.
- A linked session's token names the device and identity. The server checks both against the signed proof. Older tokens can omit those fields. Once the server checks devices, the proof is still required.
- A connected app can pass on a newer signed list. When the server learns of a removal it disconnects the removed device. [Your devices](../../docs/encryption.md#approve-or-remove-a-device) explains when that happens.
- An owner who has nobody to invite them back uses this computer: "Let an owner back in" in the desktop app, or `moneymap-server recover`, shows a code to type on the new device.

The server still trusts the cloud for roles and for where to send records during a move. See [the remaining trust assumptions](../../docs/encryption.md#what-it-doesnt-protect-against).

People's identities are in the household's database, so they come along when it moves or is restored on another computer.

## Run it in the background

People get it from [installers](../../installers/README.md). To install a build of your own, set the cloud's address when building it, because the background service takes no options. In `apps/server`:

```
go build -ldflags "-X main.defaultCloud=https://example.com" -o bin/ ./cmd/moneymap-server
bin/moneymap-server install
```

It starts with the computer, before anyone signs in. Run the same commands with newer code to replace it. It never runs in local mode, and its setup page is at http://localhost:47821.

`moneymap-server uninstall` removes it and keeps the records. Add `--delete-data` to delete the data folder and the desktop app's settings and cache. On Windows this affects everyone who used the app. The command shows what will be lost and asks you to type `delete`. A backup folder you chose is protected. If it's inside a folder that would be deleted, choose another location before uninstalling.

To preview the deletion, add `--dry-run`. To skip the question, add `--yes`. To use the same checks as the Windows uninstaller, supply a new file name with `--dry-run --plan FILE`, then pass that file to `--yes --plan FILE`. If the folders, households, move status or backup and recovery warnings change, the command stops. Review a fresh preview before trying again.

|            | Windows                                                                       | Linux, with systemd                                             |
| ---------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Install it | In a terminal opened with "Run as administrator"                              | As yourself, without sudo                                       |
| Runs as    | Its own Windows account, `NT SERVICE\MoneyMap`, with few other rights         | You, so that it can write backups to any folder you can         |
| Program    | `C:\Program Files\MoneyMap`                                                   | `~/.local/bin`, or where it is if a package put it under `/usr` |
| Records    | `C:\ProgramData\MoneyMap`, which only administrators and the service can open | `~/.local/share/moneymap`, which only you can open              |
| Logs       | `logs` in the same folder                                                     | `journalctl --user -u moneymap-server`                          |

## Control it

The server has no window of its own. [Its desktop app](desktop/README.md) and its command line both ask the running server to do things, so everything works on a computer without a screen too:

| Command                                                        | What it does                                              |
| -------------------------------------------------------------- | --------------------------------------------------------- |
| `moneymap-server status`                                       | Shows the pairing code, or how the server is doing        |
| `moneymap-server start`                                        | Starts it again                                           |
| `moneymap-server stop`                                         | Stops it until you start it or the computer restarts      |
| `moneymap-server update`                                       | Installs the newest release now                           |
| `moneymap-server backup`                                       | Lists the commands for backups                            |
| `moneymap-server backup folder "E:\MoneyMap backups"`          | Chooses the folder, such as one on a USB drive            |
| `moneymap-server backup schedule daily 3`                      | Backs up every day at 3 AM. `friday 22` does so weekly    |
| `moneymap-server backup now`, `list`, `key` and `restore FILE` | Backs up, lists backups, shows the recovery key, restores |
| `moneymap-server recover`                                      | Shows a code that lets an owner back in on a new device   |

They look for the installed server. For another one, end the command with `-data` and its data folder. `moneymap-server` by itself lists all commands.

They reach it through a named pipe on Windows and a socket in the data folder on Linux, never the network. The messages are in `control.proto` in the contract. Only administrators of the computer can use it on Windows, elevated or not, and only the person the server runs as (or root) on Linux. The exception is `start`, which asks the system instead of the server, and on Windows works for everyone who is signed in at the computer.

It can't be stopped during a backup, a restore or an update.

## Backups

The server backs up every night at 3 AM in the household's time zone, which is this computer's, unless someone changes the schedule. If the computer was off, it backs up once it's on. If nothing has changed since the newest backup, it doesn't make another, and until someone has saved something it makes none. Choosing a folder or a schedule doesn't make one either. A failed backup is tried again after 5 minutes, then less and less often, up to every hour.

- **Where:** any folder that the server can write to. Until someone chooses one it's `backups` in the data folder, which doesn't help if the drive fails, so the apps say so. They also say it about other folders on the records' drive, except ones that the server knows are synced: on Windows, those of apps that tell Windows, such as OneDrive and Dropbox, and on Linux, Dropbox's. The server leaves a note in the folder, and doesn't write there if the note is gone: the drive may not be plugged in.
- **What's kept:** the household's newest 10 in each folder. Choosing another folder moves them there, and the limit applies again at the next backup. Just before it updates itself, the server also makes one in the data folder's `backups`, with `before-update` in its name, unless the newest there has the same records.
- **What's in one:** a copy of the household's database, compressed and encrypted with the recovery key. It doesn't have the server's own keys, so a computer that restores one still has to be paired with the household.
- **On Windows** the service has its own account. When someone chooses a folder it can't use, the app or command gives that account access to it, as that person. The account can't sign in to a network folder that needs a password.

The recovery key is made when the server first starts, and is in `recovery-keys.txt` in the data folder. If the computer is lost, nothing else opens the backups, so keep a copy somewhere else. Entering a key to restore a file leaves this computer's key and its saved status unchanged.

Moving a household copies the current records. Before the old computer is released, the receiving server encrypts and verifies a backup of the incoming database with its own key. Cancelling discards that copy. Once the move goes through, the new server puts the backup in its local `backups` folder. If the folder is busy or unavailable, the server reports the problem and retries with the same encrypted copy, even after a restart. Scheduled backups to another drive continue independently. Save the receiving computer's key. Earlier backups stay where they were and still need their original keys.

If the server has no encrypted copy that it can open once the move goes through, for example because it was updated in the middle of the move, it still opens the household and reports the problem. It backs up the live records to the scheduled folder as soon as possible. That backup can include later edits.

Restoring disconnects the apps, backs up the household's records in the data folder's `backups` if there are any that the newest one there doesn't have, and replaces them. The apps then load the restored ones. A backup from a newer version is refused. One from another household, such as a deleted one, takes the recovery key it was made with, even if the server has it. Its records then become this household's, which keeps its own members, roles and recovery key, but gets the main currency that the records were made with. The backup of the replaced records has `before-restore` in its name, and restoring it undoes the restore.

Owners can also back up and restore from the web or phone app, over the same encrypted connection as everything else. There they can only choose from the backups that the server finds in its folders, and the recovery key never leaves the computer: a backup made with a key that the server doesn't have can only be restored on the computer itself.

A backup can be opened without MoneyMap too, with [age](https://github.com/FiloSottile/age) and a file that has the recovery key in it:

```
age --decrypt -i key.txt moneymap-….db.gz.age | gunzip > household.db
```

## Updates

A server that was installed from a release keeps itself up to date. It looks for a newer one a few times a day, and installs it once nobody has been connected for 10 minutes, or after a day. Owners can also start an update from the web or phone app, and anyone who can use the desktop app or the command line can do it there.

1. The server backs up the records, and downloads the new version and its own version.
2. The updater checks both and installs the new one.
3. If that doesn't answer within 5 minutes, or stops again, the updater installs the old version again. The server tries a version by itself at most 3 times, a day apart.

- **Only genuine releases:** each release has a signed list of its files. Only [releases](../../README.md#release) can use the key. The public half is in `internal/release`. The updater checks the signature itself and never installs an older release, so not even someone who controls the server or the downloads can have it install something else.
- **The updater runs apart from the server**, because it has to outlive it. It saves each step first, so after a power cut it starts again when the computer does.
- **The records:** before a new version changes the database's tables, it keeps a copy of the file. If the new version doesn't work, the old one gets that copy back. Until the updater is sure, the new version doesn't let apps connect, so nothing they save is lost that way. If the updater was stopped, the server starts it again after 10 minutes.
- **After a restart**, the server syncs the records and any files left by an interrupted update before letting apps in. If that fails, it stops. On Linux the filesystem that holds the records must also support syncing folders. Backups can still go to a network drive.

|                 | Windows                                              | Linux, installed by yourself                      | Linux, from the `.deb`                             |
| --------------- | ---------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------- |
| Updater         | The service `MoneyMapUpdater`, with full rights      | The user unit `moneymap-server-updater`           | The system unit `moneymap-server-updater`, as root |
| Its state, logs | `C:\Program Files\MoneyMap\updater`                  | `updater` in the data folder, `journalctl --user` | `/var/lib/moneymap-server-updater`, `journalctl`   |
| It installs     | The setup program, or the `.zip` if that wasn't used | The `.tar.gz`                                     | The `.deb`                                         |

MoneyMap Server (Staging) does the same with [builds of its own](../../installers/README.md#the-staging-server), but within minutes.

A server that you built yourself, that runs with other options, or that isn't installed never updates itself.

## Reach it from other networks

`internal/tunnel` runs a [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/), so nobody has to open a port on their router. It starts once the server is paired. If the cloud has a domain, each household gets a permanent address on it. Otherwise it's a quick tunnel, which gets a new address each time it starts and which Cloudflare doesn't promise to keep up.

It downloads a fixed version of Cloudflare's `cloudflared` into the data folder and checks it before each start. To update it, change the version and checksums in `internal/tunnel/cloudflared.go`. What comes through a tunnel only reaches the handler the package was given, never the address in `-addr`.

The tests use a stand-in for `cloudflared`. To try the real one, set `MONEYMAP_TEST_QUICK_TUNNEL=1` and run `go test ./internal/tunnel`.

## What's here

| Path                  | What it is                                                                      |
| --------------------- | ------------------------------------------------------------------------------- |
| `internal/store`      | The database, the rules for changing records, and the history of every change   |
| `internal/live`       | The WebSocket at `/ws`: signing in, loading, saving and live updates            |
| `internal/channel`    | [Encrypting](../../docs/encryption.md) what apps and the server tell each other |
| `internal/httpapi`    | Everything else over HTTP                                                       |
| `internal/cloud`      | The connection to the cloud, and checking the access tokens it signs            |
| `internal/home`       | Serving the household that the cloud assigned. All that a tunnel reaches        |
| `internal/setup`      | The page that shows the pairing code                                            |
| `internal/rates`      | Downloading exchange rates                                                      |
| `internal/market`     | Share prices and searching for shares                                           |
| `internal/identity`   | Checking the lists of devices that people's own devices sign                    |
| `internal/recovery`   | The code that lets an owner back in                                             |
| `internal/member`     | Who a request comes from. Everything that touches records needs one             |
| `internal/backup`     | Making, keeping and restoring backups                                           |
| `internal/control`    | The channel to the desktop app and the command line                             |
| `internal/tunnel`     | The Cloudflare Tunnel                                                           |
| `internal/background` | Installing it as a Windows or systemd service                                   |
| `internal/release`    | Finding, checking and downloading releases                                      |
| `internal/update`     | When to update, and preparing for it                                            |
| `internal/updater`    | Installing an update, and going back if it doesn't work                         |
| `internal/edition`    | What differs between this server and the staging one that can be beside it      |
| `internal/timezone`   | Which time zone this computer is set to, and when its clocks change             |
| `internal/keyfile`    | Private keys on disk                                                            |
| `internal/fileswap`   | Replacing and deleting files that Windows may still have open                   |

The server lists changes to financial records and returns up to 200 recent entries in a [record's history](internal/store/record_history.go). Members' personal settings are excluded from record history. It also [shares presence](internal/live/presence.go) with other connected apps so they can show where people are working.

Share prices come from Yahoo Finance, which has no official API: `internal/market` asks what its website asks, without an account or key, so it can stop working any day. Prices that people type in or trade at always work, and are used until there's a newer one. The server asks Yahoo itself, not through the cloud, because then the cloud would learn which shares a household has. The tests use a stand-in for Yahoo. To try the real one, set `MONEYMAP_TEST_YAHOO=1` and run `go test ./internal/market`.

Exchange rates come from the [Bank of Canada](https://www.bankofcanada.ca/valet/docs), which has them from 2017 on. Amounts from before that use the first one.

## Changing the database

The tables are in `internal/store/migrations`, and the queries in `internal/store/queries.sql`. The first migration starts with the units and formats that columns use. Once a migration has shipped, never edit it: add another one. It runs unattended on people's computers. After changing either, run `go generate ./...` here to update the code in `internal/store/db`, and commit it.
