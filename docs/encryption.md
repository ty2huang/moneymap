# How records are encrypted on the way

A household's records are on its home computer. When someone opens MoneyMap, the records go from there to their browser through a Cloudflare Tunnel. Cloudflare ends the usual web encryption (TLS) inside its own network, so without anything more it could read them.

MoneyMap therefore encrypts everything between the browser and the home computer a second time, with keys that only those two have. It uses the [Noise Protocol Framework](https://noiseprotocol.org/noise.html), which WireGuard and WhatsApp are also built on, in the variant `Noise_NK_25519_ChaChaPoly_SHA256`. The exact format is at the top of [`session.proto`](../packages/contract/proto/moneymap/home/v1/session.proto).

## What it protects against

- **Reading records on the way.** Cloudflare, an internet provider or anyone else in between sees only scrambled bytes. That includes the token that lets someone in, so nobody can copy it and use it themselves.
- **Changing records on the way.** A message that was altered, repeated, cut off or left out ends the connection, and nothing in it is saved.
- **Posing as the home computer.** Someone who takes over the tunnel or its address doesn't have the home computer's key, so apps don't talk to them.
- **Keeping recordings for later.** Each connection has new keys, which are thrown away afterwards. Stealing the home computer's key later doesn't open old recordings.

There is no way around it. Apps never connect to a home computer without encryption, and a paired MoneyMap Server refuses apps that try. Only local mode, which has made-up records, works without.

## What it doesn't protect against

- **Whoever controls MoneyMap's cloud account, or Cloudflare itself, if they attack on purpose.** Reading along isn't enough for them any more, but two other ways are open:
  - The web app itself comes from there. A changed one could send the records elsewhere.
  - The cloud says who is in a household. A changed one could say that the attacker is an owner.
- **The first visit in each browser.** The browser learns the home computer's key from the cloud. After that it remembers the key and asks before it accepts another. To be sure from the start, choose "Check your connection" in the menu under your name, and compare the security code with the one that MoneyMap Server shows on the home computer.
- **What can be seen from outside.** The times, the sizes of messages and the internet addresses of both ends aren't hidden.
- **Anyone who can use the home computer or a signed-in device.** The records aren't encrypted on the home computer's own disk. Use its disk encryption, such as BitLocker, for that.

The cloud still knows people's names and email addresses, the household's name and members, and when its home computer is online. It never gets accounts, transactions or anything else from the records.

To get share prices, the home computer asks Yahoo Finance about each share that the household has traded, and about what people type when they search for one. Yahoo therefore sees those symbols and the home's internet address, but not how many shares there are or whose they are. The cloud sees none of it.

Two later steps would close most of the first gap: an installed app, which doesn't load its code from the cloud each time, and having the home computer ask an owner before it lets a new person or device in.

## The keys

| Key                                         | Where it is                                                         | What it's for                                     |
| ------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------- |
| `channel-key.pem`                           | The home computer's data folder. Its public part goes to the cloud  | What apps encrypt to                              |
| `server-key.pem`                            | The home computer's data folder. Its public part is the server's id | Proving to the cloud that it's the same computer  |
| `ACCESS_TOKEN_KEYS`                         | The cloud. The home computer gets the public parts                  | Signing the tokens that let people in             |
| `moneymap.server.<household>`, a public key | Each browser's local storage                                        | Noticing when a household's home computer changes |

Security codes are 100 bits of the SHA-256 hash of the public key in `channel-key.pem`, so two computers never have the same one in practice.

The cryptography comes from [flynn/noise](https://github.com/flynn/noise) and Go's own libraries in the server, and from [noble](https://paulmillr.com/noble/) in the apps, where the handshake is in [`channel.ts`](../packages/client/src/channel/channel.ts). Both are tested against the same example, [`channel.json`](../packages/contract/testdata/channel.json). Nobody outside the project has reviewed how MoneyMap uses them.
