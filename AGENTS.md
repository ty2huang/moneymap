# Rules for working in this repository

- Avoid shortcuts and tech debt. Build things optimally the first time, unless an external dependency prevents it.
- Before you ask Greptile to review a pull request, have a subagent review it and fix what holds up. Each Greptile review costs credits, so ask only once checks pass and you have high confidence of no more anticipated file changes. Monitor the PR for feedback, and continue asking Greptile for review until it gives no more feedback and a confidence score of 5/5. If there’s nothing actionable to change, report what’s blocking that goal to the maintainer and wait for guidance before spending credits on the same commit again.

## Compatibility

The home server is released first, and the web app, the cloud and the Android app follow days later, once people's servers have updated. Merging puts a change on staging only, except that merging a new `VERSION` also starts a release, so a pull request that changes one can't change anything else. `apps/server/VERSION` is for the server, `apps/web/VERSION` for the web app and the cloud, and `apps/mobile/VERSION` for the Android app. One pull request can change the last two together.

- A new server has to work with the web app and cloud that are online. If it needs something new from them, it also has to work without that.
- When the web app starts to need something new from the server, raise `Protocol` in `apps/server/internal/live` and both `PROTOCOL` and `OLDEST_SERVER_PROTOCOL` in `packages/client/src/data/client.ts`. Release a server with it before the web app.
- People update the Android app themselves, and it can be released without the web app and the cloud, or they without it. So keep the cloud and the server working with the apps that people have.
- Migrations of the cloud's database only add things, because the version that's online keeps running on the new tables.
- `pnpm e2e` tests the web app, cloud and server together. Keep it covering what people rely on: it's also how releases check that versions work together.
- Don't add the label `phones` to most pull requests, even ones that change the Android app. It tests the app in a real emulator, and GitHub already tests those in apksim, which takes far less time and memory. Only a change to how the phone signs in needs it before it's merged, because apksim has no Chrome. For that, add it after the last push, and wait for the test. If more is pushed, remove it and add it again. A pull request that releases the app does this test by itself. See [apps/mobile](apps/mobile/README.md#test-it).
- iPhones aren't supported for now, but may be later. Keep `apps/mobile` one app for both: don't remove what's there for iOS, and prefer packages that work on both. Changes don't have to be tested on an iPhone.

## Comments

- Only write a comment if a careful reader could make a mistake without it. Good reasons are why something is done, a limit set from outside, a unit or format, or an effect somewhere else.
- Try a clearer name, a type or a test first.
- Don't restate the code, narrate steps, label sections or describe past changes.
- In API definitions, include what a caller needs to know. They shouldn't have to read the server's code to use it.
- If something isn't done optimally, say why and link to the source.
- When code changes, fix or delete its comments in the same change.
