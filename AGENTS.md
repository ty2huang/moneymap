# Rules for working in this repository

- Avoid shortcuts and tech debt. Build things optimally the first time, unless an external dependency prevents it.
- Before you ask Greptile to review a pull request, have a subagent review it and fix what holds up. Each Greptile review costs credits, so ask only once checks pass and you have high confidence of no more anticipated file changes. Monitor the PR for feedback, and continue asking Greptile for review until it gives no more feedback and a confidence score of 5/5. If there’s nothing actionable to change, report what’s blocking that goal to the maintainer and wait for guidance before spending credits on the same commit again.

## Set up

Install [Node.js](https://nodejs.org) 22 (22.22.2 or later), 24 (24.15 or later) or 26 and later, [pnpm](https://pnpm.io/installation) and [Go](https://go.dev/dl/) 1.27 or later. Then run this in every new clone or worktree, on Windows or Linux:

```
node scripts/setup.ts
```

It installs the packages and downloads the Go modules. Running it again is safe.

- `pnpm dev`, `pnpm check` and `pnpm e2e` need no environment variables or keys. `pnpm e2e` needs Chrome.
- Only `pnpm dev:cloud`, for trying Google sign-in and pairing, needs `apps/cloud/.env`. [apps/cloud](apps/cloud/README.md#run-it) says how to make one. Git ignores it, so copy it into a new worktree yourself. Never commit it.
- Building the server's desktop app on Linux [needs system packages](apps/server/desktop/README.md#build-it) too.

## Compatibility

Merging only puts a change on staging. The maintainer [releases](README.md#release) all parts together, with one version: first the server, then the web app and the cloud, then the Android app. The web app and the cloud are new for everyone at once, but home servers take a day or longer to update, and people update the Android app themselves. So every part meets older versions of the others.

- The web app and the Android app have to work with the newest released server, not only with the one in the same pull request. Pull requests test the Android app with it, but the web app's own tests only use it in a release, which stops if one fails. Hide what that server can't do yet. For that, raise `Protocol` in `apps/server/internal/live` and `PROTOCOL` in `packages/client/src/data/client.ts` with the change, and compare with the `protocol` in the server's `Welcome`.
- `OLDEST_SERVER_PROTOCOL` in `client.ts` is the oldest server that the apps open. Only raise it to one that has been released, because the apps ask people with an older server to update it before they can do anything.
- The server and the cloud have to work with older apps: the web app that's online now, and the Android apps that people have. If they need something new from an app, they also have to work without that.
- Migrations of the cloud's database only add things, because the version that's online keeps running on the new tables.
- `pnpm e2e` tests the web app, cloud and server together. Keep it covering what people rely on: it's also how pull requests and releases check that versions work together. Then `MONEYMAP_SERVER` is set, to a server that can be older. A test of something that it may not have yet stops there, if the app hides it.
- Don't add the label `phones` to most pull requests, even ones that change the Android app. It tests the app in a real emulator, and GitHub already tests those in apksim, which takes far less time and memory. Only a change to how the phone signs in needs it before it's merged, because apksim has no Chrome. For that, add it after the last push, and wait for the test. If more is pushed, remove it and add it again. A release does this test by itself, before it publishes anything. See [apps/mobile](apps/mobile/README.md#test-it).
- iPhones aren't supported for now, but may be later. Keep `apps/mobile` one app for both: don't remove what's there for iOS, and prefer packages that work on both. Changes don't have to be tested on an iPhone.

## Comments

- Only write a comment if a careful reader could make a mistake without it. Good reasons are why something is done, a limit set from outside, a unit or format, or an effect somewhere else.
- Try a clearer name, a type or a test first.
- Don't restate the code, narrate steps, label sections or describe past changes.
- In API definitions, include what a caller needs to know. They shouldn't have to read the server's code to use it.
- If something isn't done optimally, say why and link to the source.
- When code changes, fix or delete its comments in the same change.
