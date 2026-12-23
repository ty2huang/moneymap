# MoneyMap's cloud

A Cloudflare Worker that serves the web app, signs people in with Google, and pairs households with their home computers. It never sees financial records: apps get those from MoneyMap Server directly, [encrypted](../../docs/encryption.md).

## Run it

You need a Google client to sign in. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a client of type "Web application" with the authorized redirect URI `http://localhost:5173/api/auth/callback/google`.

Then, in this folder, make a `.env` and add the client's id and secret to it:

```
node scripts/newSecrets.ts > .env
```

From the repository's root:

```
pnpm dev:cloud
```

It starts the Worker, a local database, the web app and MoneyMap Server. Open http://localhost:5173 to sign in, and http://localhost:47822 for the pairing code. (An installed MoneyMap Server shows its own at 47821.) To start over, delete `data` here and in `apps/server`, and `.cloudflare` here.

## Put it online

Every merge into `main` goes online once the GitHub checks pass (`.github/workflows/deploy.yml`). The workflow then checks that the new web app is being served and that signing in starts. It keeps the Worker's secrets, and stops if one is missing. To undo a merge, revert it.

It doesn't change the database's tables. If a pull request adds a migration, run it with `DATABASE_URL=<its address> pnpm migrate` before merging, so write migrations that the version online can work with too.

The workflow needs a Cloudflare API token as the GitHub secret `CLOUDFLARE_API_TOKEN`. Start from the template "Edit Cloudflare Workers", add Account > Hyperdrive > Edit, and limit it to one account. Put it in an environment named `production` that only `main` can use, under Settings > Environments. A repository secret works too, but then a workflow on any branch of this repository can read it. Pull requests from forks never can.

### The first time

It fits Cloudflare's and Neon's free plans.

1. Create a Neon database, and its tables with `DATABASE_URL=<its address> pnpm migrate`.
2. Create a Hyperdrive configuration for it **with query caching turned off**. Put its id in `cloudflare.config.ts`, and the database's region under `placement`.
3. Make another `.env`, outside the repository, with the real address as `APP_ORIGIN`, such as `https://example.com`. Add its `/api/auth/callback/google` to the Google client's redirect URIs. The workflow expects the Worker's `workers.dev` address; for a domain, change `scripts/findAddress.ts`.
4. Run `pnpm build` at the root, then `pnpm run deploy --secrets-file <the .env>` here. Do the same to change a secret later.

While Google's consent screen is in testing, only the people listed there as test users can sign in.

| Secret                                     | What it is                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `APP_ORIGIN`                               | Where people open MoneyMap. Home servers check it, so changing it means updating them                            |
| `AUTH_SECRET`                              | Signs the cookies. Changing it signs everyone out                                                                |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The Google client                                                                                                |
| `ACCESS_TOKEN_KEYS`                        | Signs the tokens that let people into home servers. `src/accessTokens.ts` says how to replace a key              |
| `TUNNELS`                                  | `off`, or `{"domain", "accountId", "zoneId", "apiToken"}` to give each household a permanent address on a domain |

The API token in `TUNNELS` needs the permissions Account > Cloudflare Tunnel > Edit, and Zone > DNS > Edit.

## What's here

| Path                 | What it is                                                                   |
| -------------------- | ---------------------------------------------------------------------------- |
| `src/api`            | The API for apps, described in `packages/contract`                           |
| `src/auth.ts`        | Signing in, with Better Auth                                                 |
| `src/homeServer.ts`  | The connection to each home server, and what's known about it                |
| `src/pairingCode.ts` | Pairing codes                                                                |
| `src/tunnels.ts`     | Creating Cloudflare Tunnels                                                  |
| `src/db`             | The tables. After changing them, run `pnpm generate` and commit `migrations` |

Not built yet: invites, changing roles, moving to another computer, and renaming or deleting a household.
