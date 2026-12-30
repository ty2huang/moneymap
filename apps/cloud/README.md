# MoneyMap's cloud

A Cloudflare Worker that serves the web app, signs people in with Google, and pairs households with their home computers. It never sees financial records: apps get those from MoneyMap Server directly, [encrypted](../../docs/encryption.md).

## Run it

You need a Google client to sign in. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a client of type "Web application" with the authorized redirect URI `http://localhost:5173/api/auth/callback/google`.

In this folder, generate a new `.env` once. The command overwrites any existing secrets.

```
node scripts/newSecrets.ts > .env
```

Fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`. Then run this from the repository's root.

```
pnpm dev:cloud
```

It starts the Worker, a local database, the web app and MoneyMap Server. Open http://localhost:5173 to sign in, and http://localhost:47822 for the pairing code. (An installed MoneyMap Server shows its own at 47821.) To start over, delete `data` here and in `apps/server`, and `.cloudflare` here.

## Put it online

There are two of everything online, a Worker and a database: staging and production. `deployments.ts` lists them. Production is at https://usemoneymap.ca, and staging at its Worker's `workers.dev` address.

**Staging** gets every merge into `main`, once the GitHub checks pass (`.github/workflows/staging.yml`). To use it with a home server, install [MoneyMap Server (Staging)](../../installers/README.md#the-staging-server), or start one with `moneymap-server run -cloud <staging's address> -addr 127.0.0.1:47824` and a data folder of its own. Other installed servers only connect to production.

**Production** only changes with a [release](../../README.md#release). The web app and the cloud are one Worker, so they're always released together.

### Go back

To put an earlier web app and cloud online sooner than a release takes, start [Go back to an earlier web app](https://github.com/ty2huang/moneymap/actions/workflows/go-back.yml) on `main` with a commit from [the list of what was online](https://github.com/ty2huang/moneymap/deployments/web-app). It tests that version with the newest released server first, and waits for a release that's still going on. Home servers and phones keep what they have. The next release publishes the web app and the cloud again if they changed since that commit, so revert what's wrong before it.

Don't put a database back to an earlier point in time. Changes that people made to their lists of devices since then would be gone, and devices that saw a newer list refuse the older one. Those people could only start again on a new device, as if they'd lost all of theirs.

All of these workflows update the database's tables, deploy, and check that the new web app is being served and that signing in starts. They keep the Worker's secrets, and stop if one is missing. The version that was online keeps running on the new tables until the deploy is done, and after going back to it, so migrations only add things.

### What GitHub needs

These are under Settings > Environments and Settings > Secrets and variables > Actions, but [GitHub's CLI](https://cli.github.com) can set them too. In a terminal, sign in with `gh auth login --web`. On Windows, use Git Bash, with `winpty` before that command and any other that asks for something. This makes the environments, or changes the ones that exist, so that only `main` can use them and nobody has to approve. Starting a release is the approval.

```
for name in staging web-release server-release server-staging production; do
  at="repos/ty2huang/moneymap/environments/$name"
  gh api --silent -X PUT "$at" -F reviewers=null -F "deployment_branch_policy[protected_branches]=false" -F "deployment_branch_policy[custom_branch_policies]=true"
  gh api "$at/deployment-branch-policies" --jq ".branch_policies[].name" | grep -qx main || gh api --silent "$at/deployment-branch-policies" -f name=main
done
```

`gh secret set <name> --env <environment> --repo ty2huang/moneymap` asks for a secret's value and stores it.

| Environment      | What it's for                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staging`        | Its secret `DATABASE_URL` is the address of staging's database                                                                                      |
| `web-release`    | Its secret `DATABASE_URL` is the address of production's, and `ANDROID_SIGNING_KEY` is the [Android app's key](../mobile/README.md#the-signing-key) |
| `server-release` | Publishes [releases of the server](../../installers/README.md#releases)                                                                             |
| `server-staging` | Publishes [staging builds of the server](../../installers/README.md#the-staging-server)                                                             |
| `production`     | Looks up production's address for the builds of the server and the Android app                                                                      |

The secret `CLOUDFLARE_API_TOKEN` is for all of them, so it's a repository secret, which a workflow on any branch of this repository can read. Pull requests from forks can't. To close that gap, put it in `staging`, `web-release` and `production` instead. Start from Cloudflare's template "Edit Cloudflare Workers", add Account > Hyperdrive > Edit, and limit it to one account. Its Zone > Workers Routes > Edit attaches [production's domain](#move-to-a-domain), so include that domain under the zones.

`DATABASE_URL` is the address without `-pooler`, because migrations need a direct connection. The release makes two more environments, and only keeps lists in them: `web-app` has what was online, and `web-app-tables` whose migrations were applied.

### The first time

Do this for staging and for production. Both fit Cloudflare's and Neon's free plans.

1. Create a Neon database, and its tables with `DATABASE_URL=<its address> pnpm migrate`.
2. Create a Hyperdrive configuration for it **with query caching turned off**. `pnpm exec cf hyperdrive create --help` lists what it needs, and `pnpm exec cf hyperdrive edit <its id> --caching-disabled` turns that off. Put its id in `deployments.ts`, and the database's region under `placement` in `cloudflare.config.ts`.
3. Make another `.env`, outside the repository, with the Worker's `workers.dev` address as `APP_ORIGIN`, such as `https://moneymap.example.workers.dev`. To use a domain that's active in the same Cloudflare account, put its address and zone in `deployments.ts` instead, and remove `APP_ORIGIN` from the `.env`. Add the address's `/api/auth/callback/google` to the Google client's redirect URIs.
4. Run `pnpm build` at the root, for staging with `VITE_STAGING=true`, and for a Worker with a domain with `VITE_ADDRESS=<its address>`. Then, here, run `pnpm exec cf build --mode <staging or production>` and `pnpm exec cf deploy --prebuilt --secrets-file <the .env>`. Do the same to change a secret later, from the commit that's online, and build it with its `VITE_VERSION=<version>` too.

While Google's consent screen is in testing, only the people listed there as test users can sign in.

| Secret                                     | What it is                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `APP_ORIGIN`                               | Where people open MoneyMap, without a slash at the end. Only for a Worker without an address in `deployments.ts` |
| `AUTH_SECRET`                              | Signs the cookies. Changing it signs everyone out                                                                |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The Google client                                                                                                |
| `ACCESS_TOKEN_KEYS`                        | Signs the tokens that let people into home servers. `src/accessTokens.ts` says how to replace a key              |
| `TUNNELS`                                  | `off`, or `{"domain", "accountId", "zoneId", "apiToken"}` to give each household a permanent address on a domain |

The API token in `TUNNELS` needs the permissions Account > Cloudflare Tunnel > Edit, and Zone > DNS > Edit.

### Move to a domain

This moves a Worker from its `workers.dev` address. The domain has to be active in the same Cloudflare account.

1. Add the domain's `/api/auth/callback/google` to the Google client's redirect URIs, and keep the old one for now.
2. Give the token in `CLOUDFLARE_API_TOKEN` the permission Zone > Workers Routes > Edit for the domain. A release checks that it can use Workers there before it publishes anything, but can't tell Edit from Read.
3. Put the domain and its zone in `deployments.ts`, merge that, and start a [release](../../README.md#release). It attaches the domain to the Worker, replacing whatever the domain led to before, and changes `APP_ORIGIN` to it. If its check of the new version can't find the domain, that can be because the domain's old DNS answer is still remembered. Re-run the failed jobs half an hour later.
4. Remove `APP_ORIGIN` from the `.env` that you keep for production, or the next secret that you change with it brings the old address back.
5. Sign in at the domain yourself, because no check asks Google.

The `workers.dev` address stays online, and leads whoever still opens it to the domain. Home servers can't connect again until they have the release's version. Most update within about a day, or at once from their desktop app. One that's off or whose update fails takes longer, and doesn't need the cloud for it.

People have to sign in again. A browser counts as a new device at the new address. If a household checks devices, [approve those](../../docs/encryption.md#approve-or-remove-a-device) from one at the old address before the release. After that, people whose approved browsers were all there have to [get back in](../../docs/encryption.md#get-back-in-after-losing-every-device). A phone app only knows the address that it was built with.

[Going back](#go-back) to a version from before the domain puts it online, at the domain, but the workflow then fails, because that version's check looks for the old address. It also doesn't lead anyone there from the old address.

## What's here

| Path                 | What it is                                                                   |
| -------------------- | ---------------------------------------------------------------------------- |
| `src/api`            | The API for apps, described in `packages/contract`                           |
| `src/auth.ts`        | Signing in, with Better Auth                                                 |
| `src/phoneSignIn.ts` | How the phone app signs in, through the phone's browser                      |
| `src/homeServer.ts`  | The connection to each home server, and what's known about it                |
| `src/pairingCode.ts` | Pairing codes                                                                |
| `src/api/devices.ts` | People's lists of devices, and messages between two of them for an approval  |
| `src/api/members.ts` | Invitations, requests to join or rejoin, and changes to membership           |
| `src/api/access.ts`  | Issuing tokens for connections to the home server                            |
| `src/tunnels.ts`     | Creating Cloudflare Tunnels                                                  |
| `src/db`             | The tables. After changing them, run `pnpm generate` and commit `migrations` |

The [home server](../server/README.md#whats-here) lists changes to financial records. The cloud's separate `ListActivity` for membership, role changes and moves between computers isn't implemented yet.
