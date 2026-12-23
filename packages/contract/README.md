# Contract

The API that the apps, MoneyMap Server and the cloud share. Change it here first; the code follows.

| Path                                        | What it is                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `proto/moneymap/home/v1/records.proto`      | The records apps edit                                                                      |
| `proto/moneymap/home/v1/session.proto`      | Connecting, loading, saving and live updates                                               |
| `proto/moneymap/home/v1/reports.proto`      | Figures the server works out                                                               |
| `proto/moneymap/cloud/v1/cloud.proto`       | People, households, access tokens. Also invites and more that the cloud doesn't answer yet |
| `proto/moneymap/cloud/v1/home_server.proto` | What MoneyMap Server and the cloud tell each other                                         |
| `proto/moneymap/control/v1/control.proto`   | How the command line and the desktop app control the server on the same computer           |
| `testdata/channel.json`                     | An encrypted conversation with known keys, for testing each app and the server             |
| `gen/`                                      | Generated Go and TypeScript. Committed, never edited by hand                               |

After changing a `.proto` file, run `pnpm generate` and commit `gen/` with it. The checks on GitHub fail if they don't match.

In TypeScript, import from `@moneymap/contract/home`, `@moneymap/contract/cloud` or `@moneymap/contract/control`. In Go, import
`github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1`.

## Rules for changing it

These apply from the first release. Until then the contract can change freely.

- Never reuse or renumber a field. Add a new one, and `reserved` the old one.
- `Hello`, `Welcome` and `Refused` stay readable by every version, so an old server and a new app can still say they don't match.
- Run `buf breaking` against the main branch before merging.
