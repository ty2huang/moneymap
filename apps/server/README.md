# MoneyMap Server

Keeps one household's records in a SQLite file on the home computer, and serves them to its apps.

It isn't ready for real records yet. There's no sign-in: in local mode, anyone who can reach the server can see and change everything. It also makes no backups.

## Run it

`pnpm dev` starts it with made-up records on port 47822, on this computer only. To choose the options yourself, run this in `apps/server`:

```
go run ./cmd/moneymap-server -local -sample
```

| Option       | What it does                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| `-local`     | Lets people in as one of three made-up members: Jordan (owner), Sam (editor) and Dev (viewer)          |
| `-sample`    | Fills an empty household with made-up accounts and transactions                                        |
| `-addr`      | Where to listen. `127.0.0.1:47821` unless you change it; `:47821` lets the rest of the network connect |
| `-web`       | A folder with the built web app, such as `../web/dist`, to serve it from the same address              |
| `-data`      | The folder for the records: `data` unless you change it. Delete it to start over                       |
| `-time-zone` | The time zone for a new household                                                                      |

Without `-sample`, a new household starts with the built-in categories and nothing else, so that you can set up your own accounts. Give it its own folder if `data` already has the made-up records. Git ignores everything in `data`:

```
pnpm build
cd apps/server
go run ./cmd/moneymap-server -local -data data/own -addr 127.0.0.1:47822 -web ../web/dist
```

Then open http://localhost:47822.

To try it with two devices on your network:

```
pnpm build
cd apps/server
go run ./cmd/moneymap-server -local -sample -addr :47821 -web ../web/dist
```

Then open `http://` + this computer's IP address + `:47821` on each.

## Run it in the background on Windows

Build it with `pnpm build`, then run this in `apps/server`, in a terminal opened with "Run as administrator":

```
bin\moneymap-server.exe install
```

It copies itself to `C:\Program Files\MoneyMap` and starts with the computer, before anyone signs in. Run the same command with a newer build to update it. `bin\moneymap-server.exe uninstall` removes it and keeps the records.

The records and logs are in `C:\ProgramData\MoneyMap`, which only administrators and the service can open. The service has its own Windows account, `NT SERVICE\MoneyMap`, with few other rights. It always listens on `127.0.0.1:47821` and never runs in local mode, so until there's a sign-in it can't be used for much.

## Reach it from other networks

`internal/tunnel` runs a [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/), so nobody has to open a port on their router. Nothing starts one yet: that comes with signing in.

It downloads a fixed version of Cloudflare's `cloudflared` into the data folder and checks it before each start. To update it, change the version and checksums in `internal/tunnel/cloudflared.go`. What comes through a tunnel only reaches the handler the package was given, never the address in `-addr`.

The tests use a stand-in for `cloudflared`. To try the real one, set `MONEYMAP_TEST_QUICK_TUNNEL=1` and run `go test ./internal/tunnel`.

## What's here

| Path                  | What it is                                                                    |
| --------------------- | ----------------------------------------------------------------------------- |
| `internal/store`      | The database, the rules for changing records, and the history of every change |
| `internal/live`       | The WebSocket at `/ws`: signing in, loading, saving and live updates          |
| `internal/httpapi`    | Everything else over HTTP                                                     |
| `internal/member`     | Who a request comes from. Everything that touches records needs one           |
| `internal/tunnel`     | The Cloudflare Tunnel                                                         |
| `internal/background` | The Windows service                                                           |
| `internal/fileswap`   | Replacing and deleting files that Windows may still have open                 |

So far it saves transactions, reimbursements, accounts, categories and settings, and works out what each account has now. Other reports aren't answered yet. Transfers and trades aren't saved yet either. Once they are, deleting an account has to delete them too, and they have to count towards balances.

## Changing the database

The tables are in `internal/store/migrations`, and the queries in `internal/store/queries.sql`. The first migration starts with the units and formats that columns use. Once a migration has shipped, never edit it: add another one. After changing either, run `go generate ./...` here to update the code in `internal/store/db`, and commit it.
