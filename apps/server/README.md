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

So far it saves transactions and reimbursements. Accounts, categories and settings can be loaded but not changed, and reports aren't answered yet.

## How the database is written

| Column      | What it holds                                                                  |
| ----------- | ------------------------------------------------------------------------------ |
| `*_cents`   | Whole cents, in the account's currency unless the row names another            |
| `*_e8`      | Hundred-millionths: one share is 100000000                                     |
| `*_e3`      | Thousandths of a percent: 4.89% is 4890                                        |
| `*_on`      | A date, YYYY-MM-DD, in the household's time zone                               |
| `*_at`      | A moment, RFC 3339 in UTC                                                      |
| `*_user_id` | A MoneyMap user. Names stay in the cloud. No owner means joint                 |
| `version`   | The number of the edit that last touched the row, from `change_sets.seq`       |
| `epoch`     | Changes when apps must load everything again, such as after restoring a backup |

- Amounts are never negative. A transaction's type, or a trade's side, says which way the money went. An empty amount isn't filled in yet.
- On cards and loans, the starting balance is what was owed.
- `transactions.category_id` is the subcategory if there is one, otherwise the category.
- Built-in categories get their ids from their names, and transactions point at them, so those names must never change.
- Deletes don't cascade. The server deletes each dependent row itself, so every deletion is in the history.
- `changes` keeps only the fields that changed, or the whole row for a delete. Catching up starts from the records as they are now and takes changes back, newest first, to rebuild exactly what was sent live.

## Rules the code depends on

- `Hub` holds one lock while it saves and passes on an edit, and while an app loads. That keeps edits in order, and means none is missed between loading and the first live update.
- A save finishes even if the app that sent it disconnects, so everyone else still hears about it.
- Sending to an app never waits. One that falls too far behind is disconnected, and catches up when it reconnects.
- The server only answers to an IP address, `localhost` or the computer's own name. Otherwise a website could point its name at this computer and read the records through a member's browser.
- `/healthz` needs no sign-in, so it must never say anything about the household.

## Changing the database

The tables are in `internal/store/migrations`, and the queries in `internal/store/queries.sql`. Once a migration has shipped, never edit it: add another one. After changing either, run `go generate ./...` here to update the code in `internal/store/db`, and commit it.
