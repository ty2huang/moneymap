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

**Production** only changes when a pull request that only changes `apps/web/VERSION`, to a version such as `1.2.3`, is merged and the release is approved. That releases everything merged so far for the web app and the cloud, with the workflow [Release the web app and the Android app](../../.github/workflows/release-web.yml). The pull request already lists what changes, and tests the new version with the newest released server, so only merge it once that passes, and nothing else was merged since. Once the commit has been on staging, the workflow does it again. If the test fails because the web app needs a newer server, [release that first](../../installers/README.md#release-a-new-version), and then re-run it. The same pull request can also release the [Android app](../mobile/README.md#release-it).

To undo a release, revert what's wrong and release that as a new version. To go back sooner, start the workflow by hand on `main` with an earlier commit from [the list of what was online](https://github.com/ty2huang/moneymap/deployments/web-app). It has to be approved too, and first waits for any other release that isn't approved or rejected yet. Phones keep the Android app they have then, because they refuse an older one.

Don't put a database back to an earlier point in time. Changes that people made to their lists of devices since then would be gone, and devices that saw a newer list refuse the older one. Those people could only start again on a new device, as if they'd lost all of theirs.

Both workflows update the database's tables, deploy, and check that the new web app is being served and that signing in starts. They keep the Worker's secrets, and stop if one is missing. The version that was online keeps running on the new tables until the deploy is done, and after going back to it, so migrations only add things.

### What GitHub needs

These are under Settings > Environments and Settings > Secrets and variables > Actions. Limit each environment to `main`.

| Environment      | What it's for                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staging`        | Its secret `DATABASE_URL` is the address of staging's database                                                                                                              |
| `web-release`    | Its secret `DATABASE_URL` is the address of production's, and `ANDROID_SIGNING_KEY` is the [Android app's key](../mobile/README.md#the-signing-key). Has required reviewers |
| `server-release` | Publishes [releases of the server](../../installers/README.md). Has required reviewers                                                                                      |
| `server-staging` | Publishes [staging builds of the server](../../installers/README.md#the-staging-server). No reviewers                                                                       |
| `production`     | Looks up production's address for the builds of the server and the Android app. No reviewers, because that's before the tests                                               |

The secret `CLOUDFLARE_API_TOKEN` is for all of them, so it's a repository secret, which a workflow on any branch of this repository can read. Pull requests from forks can't. To close that gap, put it in `staging`, `web-release` and `production` instead. Start from Cloudflare's template "Edit Cloudflare Workers", add Account > Hyperdrive > Edit, and limit it to one account.

`DATABASE_URL` is the address without `-pooler`, because migrations need a direct connection. The release workflow makes two more environments, and only keeps lists in them: `web-app` has what was online, and `web-app-tables` whose migrations were applied.

### The first time

Do this for staging and for production. Both fit Cloudflare's and Neon's free plans.

1. Create a Neon database, and its tables with `DATABASE_URL=<its address> pnpm migrate`.
2. Create a Hyperdrive configuration for it **with query caching turned off**. Put its id in `deployments.ts`, and the database's region under `placement` in `cloudflare.config.ts`.
3. Make another `.env`, outside the repository, with the real address as `APP_ORIGIN`, such as `https://example.com`. Add its `/api/auth/callback/google` to the Google client's redirect URIs. That can be the Worker's `workers.dev` address. For a domain, put it in `deployments.ts` too, and [add it to the Worker](#move-to-a-domain) after the next step.
4. Run `pnpm build` at the root, for staging with `VITE_STAGING=true`, and for a Worker with a domain with `VITE_ADDRESS=<its address>`. Then, here, run `pnpm exec cf build --mode <staging or production>` and `pnpm exec cf deploy --prebuilt --secrets-file <the .env>`. Do the same to change a secret later, from the commit that's online.

While Google's consent screen is in testing, only the people listed there as test users can sign in.

| Secret                                     | What it is                                                                                                       |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `APP_ORIGIN`                               | Where people open MoneyMap, without a slash at the end. To change it, see [below](#move-to-a-domain)             |
| `AUTH_SECRET`                              | Signs the cookies. Changing it signs everyone out                                                                |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | The Google client                                                                                                |
| `ACCESS_TOKEN_KEYS`                        | Signs the tokens that let people into home servers. `src/accessTokens.ts` says how to replace a key              |
| `TUNNELS`                                  | `off`, or `{"domain", "accountId", "zoneId", "apiToken"}` to give each household a permanent address on a domain |

The API token in `TUNNELS` needs the permissions Account > Cloudflare Tunnel > Edit, and Zone > DNS > Edit.

### Move to a domain

This moves a Worker from its `workers.dev` address without cutting anyone off. The domain has to be active in the same Cloudflare account.

1. In Cloudflare's dashboard, open the Worker's Domains tab and add the domain with Add Domain. Deploys leave it there, and the `workers.dev` address stays online.
2. Add the domain's `/api/auth/callback/google` to the Google client's redirect URIs, and keep the old one for now.
3. Put the domain in `deployments.ts`, and [release the server](../../installers/README.md#release-a-new-version). It works with the cloud at both addresses. Installed servers update by themselves, most within about a day, but one that's off or whose update fails takes longer. `moneymap-server status` and the web app's Household page show a server's version. From here on, pull requests that release the web app or the Android app fail until step 4, and the workflow shouldn't be started by hand for a version with the domain, because that isn't checked.
4. Under Settings > Variables and Secrets, change `APP_ORIGIN`. From then on, people sign in at the domain, and a server that hasn't updated can't connect again until it has. It doesn't need the cloud for that. Sign in there yourself, because no check asks Google.
5. Release the web app right after, from a pull request that's ready before step 4 and up to date, so that it checks the domain. It leads whoever still opens the old address to the domain. Until it's online, nobody can sign in at the old address, and servers that are still connected there keep sending people to it.

People have to sign in again. A browser counts as a new device at the new address. If a household checks devices, [approve those](../../docs/encryption.md#approve-or-remove-a-device) from one at the old address before step 5. After that, people whose approved browsers were all there have to [get back in](../../docs/encryption.md#get-back-in-after-losing-every-device). A phone app only knows the address that it was built with.

Going back to a version from before step 5 puts it online, but the workflow then fails, because it looks for the old address. That version works at the domain, but no longer leads there from the old address, so old links and bookmarks stop working. To go back to the old address too, first change `APP_ORIGIN` back. The servers from step 3 work there as well.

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
