# MoneyMap Server

Keeps one household's records in a SQLite file on the home computer, and serves them to its apps.

It isn't ready for real records yet. There's no sign-in: in local mode, anyone who can reach the server can see and change everything. It also makes no backups.

## Run it

`pnpm dev` starts it with made-up records, on this computer only. To choose the options yourself, run this in `apps/server`:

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
go run ./cmd/moneymap-server -local -data data/own
```

To try it with two devices on your network:

```
pnpm build
cd apps/server
go run ./cmd/moneymap-server -local -sample -addr :47821 -web ../web/dist
```

Then open `http://` + this computer's IP address + `:47821` on each.

## What's here

| Path               | What it is                                                                    |
| ------------------ | ----------------------------------------------------------------------------- |
| `internal/store`   | The database, the rules for changing records, and the history of every change |
| `internal/live`    | The WebSocket at `/ws`: signing in, loading, saving and live updates          |
| `internal/httpapi` | Everything else over HTTP                                                     |
| `internal/member`  | Who a request comes from. Everything that touches records needs one           |

So far it saves transactions, reimbursements, accounts, categories and settings, and works out what each account has now. Other reports aren't answered yet. Transfers and trades aren't saved yet either. Once they are, deleting an account has to delete them too, and they have to count towards balances.

## Changing the database

The tables are in `internal/store/migrations`, and the queries in `internal/store/queries.sql`. The first migration starts with the units and formats that columns use. Once a migration has shipped, never edit it: add another one. After changing either, run `go generate ./...` here to update the code in `internal/store/db`, and commit it.
