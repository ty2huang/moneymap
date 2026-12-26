# Contract

The API that the apps, MoneyMap Server and the cloud share. Change it here first; the code follows.

| Path                                        | What it is                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `proto/moneymap/home/v1/records.proto`      | The records apps edit                                                                      |
| `proto/moneymap/home/v1/session.proto`      | Connecting, loading, saving and live updates                                               |
| `proto/moneymap/home/v1/reports.proto`      | Figures the server works out                                                               |
| `proto/moneymap/cloud/v1/cloud.proto`       | Households, invitations, device approvals and access tokens                                |
| `proto/moneymap/cloud/v1/home_server.proto` | What MoneyMap Server and the cloud tell each other                                         |
| `proto/moneymap/control/v1/control.proto`   | How the command line and the desktop app control the server on the same computer           |
| `proto/moneymap/identity/v1/identity.proto` | Signed lists of devices                                                                    |
| `testdata/channel.json`                     | An encrypted conversation with known keys, for testing each app and the server             |
| `testdata/identity.json`                    | Shared examples for device proofs and invitations                                          |
| `testdata/recovery.json`                    | Shared examples for owner recovery                                                         |
| `gen/`                                      | Generated Go and TypeScript. Committed, never edited by hand                               |

After changing a `.proto` file, run `pnpm generate` and commit `gen/` with it. The checks on GitHub fail if they don't match.

In TypeScript, import from `@moneymap/contract/home`, `@moneymap/contract/cloud`, `@moneymap/contract/identity` or `@moneymap/contract/control`. In Go, import
`github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1`.

## Rules for changing it

A new home server must work with the web app and cloud already online. Release the server first and allow several days for updates.

- Never reuse or renumber a field. Add a new one, and `reserved` the old one.
- `Hello`, `Welcome` and `Refused` stay readable by every version, so an old server and a new app can still say they don't match.
- If the web app requires a new server feature, raise `Protocol` in [session.go](../../apps/server/internal/live/session.go) and both `PROTOCOL` and `OLDEST_SERVER_PROTOCOL` in [client.ts](../client/src/data/client.ts). Cover the change in `pnpm e2e`.
- Run `buf breaking` against the main branch before merging.
