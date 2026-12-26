# How records are encrypted on the way

A household's records are on its home computer. When someone opens MoneyMap, the records go from there to their browser through a Cloudflare Tunnel. Cloudflare ends the usual web encryption (TLS) inside its own network, so without anything more it could read them.

MoneyMap therefore encrypts everything between the browser and the home computer a second time, with keys that only those two have. It uses the [Noise Protocol Framework](https://noiseprotocol.org/noise.html), which WireGuard and WhatsApp are also built on, in the variant `Noise_NK_25519_ChaChaPoly_SHA256`. The exact format is at the top of [`session.proto`](../packages/contract/proto/moneymap/home/v1/session.proto).

## What it protects against

- **Reading records on the way.** Cloudflare, an internet provider or anyone else in between sees only scrambled bytes. That includes the token that lets someone in, so nobody can copy it and use it themselves.
- **Changing records on the way.** A message that was altered, repeated, cut off or left out ends the connection, and nothing in it is saved.
- **Posing as the home computer.** Someone who takes over the tunnel or its address doesn't have the home computer's key, so apps don't talk to them.
- **Posing as someone in the household.** The home computer only lets people in on devices that they approved themselves, see [below](#people-and-their-devices). Someone who knows a person's Google password, or a cloud that names somebody else, doesn't have one.
- **Keeping recordings for later.** Each connection has new keys, which are thrown away afterwards. Stealing the home computer's key later doesn't open old recordings.

There is no way around it. Apps never connect to a home computer without encryption, and a paired MoneyMap Server refuses apps that try. Only local mode, which has made-up records, works without.

## What it doesn't protect against

- **Whoever controls MoneyMap's cloud account, or Cloudflare itself, if they attack on purpose.** They can't let themselves in, but other ways are open:
  - The web app itself comes from there. A changed one could send the records elsewhere. The phone app isn't loaded from there.
  - The cloud says what role each person has, and what they're called. A changed one could make a viewer an owner, or show an owner a wrong name beside a request to join. It can't make up a person who the home computer doesn't know.
  - The cloud arranges moves to another computer. A changed one could start one, and have the home computer copy the household to a computer of the attacker's.
- **Whoever is first when a household is created.** The home computer takes the first owner who connects after it was paired for the right one. So does one that was set up before devices needed approval, the first time an owner opens the new web app.
- **People in the household.** Each person manages their own devices, and owners don't hear about them.
- **The first visit in each browser.** The browser learns the home computer's key from the cloud. After that it remembers the key and asks before it accepts another. To be sure from the start, choose "Check your connection" in the menu under your name, and compare the security code with the one that MoneyMap Server shows on the home computer.
- **What can be seen from outside.** The times, the sizes of messages and the internet addresses of both ends aren't hidden.
- **Anyone who can use the home computer or a signed-in device.** The records aren't encrypted on the home computer's own disk. Use its disk encryption, such as BitLocker, for that.

The cloud still knows people's names and email addresses, the household's name and members, and when its home computer is online. It never gets accounts, transactions or anything else from the records.

To get share prices, the home computer asks Yahoo Finance about each share that the household has traded, and about what people type when they search for one. Yahoo therefore sees those symbols and the home's internet address, but not how many shares there are or whose they are. The cloud sees none of it.

## People and their devices

Each device that someone uses MoneyMap on makes a key of its own, and never shows it to anyone. Each person has a list of their devices, and every change to it is signed by a device that's already on it. The list's first entry never changes and says whose it is, so it's the person's identity. The cloud passes these lists around but can't change them. [`identity.proto`](../packages/contract/proto/moneymap/identity/v1/identity.proto) has the format.

- **Getting in.** A home computer remembers the identity of each person in the household. It only talks to devices that are on that person's list and prove it for each connection. The token that the cloud gives a device to connect with only works for that device and identity. Neither the home computer nor a person's devices go back to an older list than one they've seen, so the cloud can't hide that a device was removed. The one exception is a phone that's too full to remember the newer list.
- **Adding a device.** The new device shows six digits, which the person types on one of their others. The two use the digits to make sure that they talk to each other, with [CPace](https://datatracker.ietf.org/doc/draft-irtf-cfrg-cpace/). Somebody in between can only guess a code when the person types one, and learns nothing else from it. After five wrong ones, the new device stops until the person asks it for another code. Safari [deletes](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/) what a website kept after seven days of use without a visit to it, and then that browser counts as a new device.
- **Joining a household.** An invite link ends in a secret that browsers don't send to the cloud. The home computer knows the public half of it. Whoever joins signs their identity with the secret, so the home computer knows that it came with the link, whatever the cloud says. Each link works once, for a few days, and an owner still has to accept.
- **Losing every device.** Nobody else can add a device for the person, so they start a new identity. Households keep to the earlier one until an owner sends another link and accepts it, and then the old devices stop working. An owner who has nobody to ask uses the home computer, which shows a code that works for 10 minutes. If that computer is gone too, they can delete the household once it has been offline, and they have had the new identity, for three days, unless an owner's device that the computer lets in was used meanwhile. Someone else who got into the person's Google account can start a new identity too. The person's own devices then ask about it, go on working, and can sign it out.
- **Removing a device.** Each home computer hears of it the next time that one of the person's other devices connects, and disconnects the removed one. The app that removes it also tells every computer that's online right away. Until then only the cloud's part is done, which signs the device out. A device that removes itself is signed out at once, so it can't tell them, and they only hear of it from the person's next one.
- **Restoring an older backup on another computer.** Its lists can be from before a device was removed or an identity was replaced. The cloud remembers what's newest and gives the older ones no tokens, and the computer catches up when the person's other devices connect.

## The keys

| Key                                         | Where it is                                                                          | What it's for                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `channel-key.pem`                           | The home computer's data folder. Its public part goes to the cloud                   | What apps encrypt to                              |
| `server-key.pem`                            | The home computer's data folder. Its public part is the server's id                  | Proving to the cloud that it's the same computer  |
| `ACCESS_TOKEN_KEYS`                         | The cloud. The home computer gets the public parts                                   | Signing the tokens that let people in             |
| A device's key                              | Each browser's IndexedDB, where it can be used but not read, or the phone's keychain | Proving that it's one of the person's devices     |
| `moneymap.server.<household>`, a public key | Each browser's local storage, or the phone's keychain                                | Noticing when a household's home computer changes |

Security codes are 100 bits of the SHA-256 hash of the public key in `channel-key.pem`, so two computers never have the same one in practice.

The cryptography comes from [flynn/noise](https://github.com/flynn/noise), [filippo.io/cpace](https://pkg.go.dev/filippo.io/cpace) and Go's own libraries in the server, and from [noble](https://paulmillr.com/noble/) and the browser in the apps, where the handshake is in [`channel.ts`](../packages/client/src/channel/channel.ts) and CPace in [`cpace.ts`](../packages/client/src/identity/cpace.ts). Both are tested against the same [examples](../packages/contract/testdata). Nobody outside the project has reviewed how MoneyMap uses them.
