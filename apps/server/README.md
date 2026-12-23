# MoneyMap Server

Keeps one household's records in a SQLite file on the home computer, and serves them to its apps.

It isn't ready for real records yet, because it makes no backups.

It runs in one of two ways:

- **Paired** with a household. It keeps a connection open to MoneyMap's cloud, which tells it who may connect, and people reach it through a Cloudflare Tunnel.
- **Local mode**, for development. Nobody signs in: anyone who can reach the server can see and change everything.

## Run it in local mode

`pnpm dev` starts it with made-up records on port 47822, on this computer only. To choose the options yourself, run this in `apps/server`:

```
go run ./cmd/moneymap-server -local -sample
```

| Option       | What it does                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| `-local`     | Lets people in as one of three made-up members: Jordan (owner), Sam (editor) and Dev (viewer)          |
| `-sample`    | Fills an empty household with made-up accounts and transactions                                        |
| `-addr`      | Where to listen. `127.0.0.1:47821` unless you change it; `:47821` lets the rest of the network connect |
| `-web`       | A folder with the built web app, such as `../web/dist-local`, to serve it from the same address        |
| `-data`      | The folder for the records: `data` unless you change it. Delete it to start over                       |
| `-time-zone` | The time zone for a new household                                                                      |

Without `-sample`, a new household starts with the built-in categories and nothing else, so that you can set up your own accounts. Give it its own folder if `data` already has the made-up records. Git ignores everything in `data`:

```
cd apps/web
pnpm build:local
cd ../server
go run ./cmd/moneymap-server -local -data data/own -addr 127.0.0.1:47822 -web ../web/dist-local
```

Then open http://localhost:47822.

To try it with two devices on your network:

```
cd apps/web
pnpm build:local
cd ../server
go run ./cmd/moneymap-server -local -sample -addr :47821 -web ../web/dist-local
```

Then open `http://` + this computer's IP address + `:47821` on each.

## Pair it

```
go run ./cmd/moneymap-server -cloud https://example.com
```

`-cloud` is the address where people open MoneyMap. Then open http://localhost:47821 on the same computer and follow it. `-no-tunnel` leaves out the tunnel, so that only browsers on this computer can connect. [apps/cloud](../cloud/README.md) says how to run a cloud of your own for development.

The data folder then has `server-key.pem`, which is how the cloud recognises this server, `channel-key.pem`, which apps encrypt to, and `assignment.json`, the household it was given. All are secret. The records are in `household-<id>.db`.

## Run it in the background

People get it from [installers](../../installers/README.md). To install a build of your own, set the cloud's address when building it, because the background service takes no options. In `apps/server`:

```
go build -ldflags "-X main.defaultCloud=https://example.com" -o bin/ ./cmd/moneymap-server
bin/moneymap-server install
```

It starts with the computer, before anyone signs in. Run the same commands with newer code to update it. `moneymap-server uninstall` removes it and keeps the records. It never runs in local mode, and its setup page is at http://localhost:47821.

|            | Windows                                                                       | Linux, with systemd                                             |
| ---------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Install it | In a terminal opened with "Run as administrator"                              | As yourself, without sudo                                       |
| Runs as    | Its own Windows account, `NT SERVICE\MoneyMap`, with few other rights         | You, so that it can write backups to any folder you can         |
| Program    | `C:\Program Files\MoneyMap`                                                   | `~/.local/bin`, or where it is if a package put it under `/usr` |
| Records    | `C:\ProgramData\MoneyMap`, which only administrators and the service can open | `~/.local/share/moneymap`, which only you can open              |
| Logs       | `logs` in the same folder                                                     | `journalctl --user -u moneymap-server`                          |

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
| `internal/member`     | Who a request comes from. Everything that touches records needs one             |
| `internal/tunnel`     | The Cloudflare Tunnel                                                           |
| `internal/background` | Installing it as a Windows or systemd service                                   |
| `internal/keyfile`    | Private keys on disk                                                            |
| `internal/fileswap`   | Replacing and deleting files that Windows may still have open                   |

So far it saves transactions, reimbursements, accounts, categories and settings, and works out what each account has now. Other reports aren't answered yet. Transfers and trades aren't saved yet either. Once they are, deleting an account has to delete them too, and they have to count towards balances.

## Changing the database

The tables are in `internal/store/migrations`, and the queries in `internal/store/queries.sql`. The first migration starts with the units and formats that columns use. Once a migration has shipped, never edit it: add another one. After changing either, run `go generate ./...` here to update the code in `internal/store/db`, and commit it.
