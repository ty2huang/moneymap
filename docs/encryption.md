# How records are encrypted on the way

When you open a household over the internet, the web or phone app connects to MoneyMap Server on the home computer through a Cloudflare Tunnel. Cloudflare terminates TLS inside its network. MoneyMap adds a second layer of encryption between the app and the server so the tunnel can carry the records without reading them.

The apps use [Noise](https://noiseprotocol.org/noise.html) (`Noise_NK_25519_ChaChaPoly_SHA256`). [The session contract](../packages/contract/proto/moneymap/home/v1/session.proto) describes the handshake, message format and device proof.

## What it protects against

- **Reading records in transit.** The tunnel carries encrypted records and an encrypted sign-in message. The cloud issues the access token in that message, so it already knows the token.
- **Changing messages.** The receiver closes the connection if a message fails authentication or arrives out of sequence. A network interruption can still leave you unsure whether the server saved a change before the connection closed.
- **Impersonating the home computer.** Once the app knows the right public key, taking over the tunnel address alone won't let someone pose as the server.
- **Impersonating a member.** Once the server checks devices, signing in to Google or presenting a cloud token alone can't open the records. See [how device approval works](#people-and-their-devices).
- **Keeping recordings for later.** Each connection uses fresh session keys. Stealing the server's long-term channel key later doesn't reveal earlier conversations.

Paired servers require this encryption. [Local development mode](../apps/server/README.md#run-it-in-local-mode) skips both encryption and sign-in. Use it only with made-up records.

## What it doesn't protect against

- **Initial setup and upgrades.** Until the first owner connects with an identity, the server trusts cloud tokens for access, including for other members. It accepts that first owner's identity without independent confirmation. This also applies when upgrading a household that predates device checks.
- **The first connection on each device.** The app learns the server key from the cloud and remembers it for that household. Once the household is open, choose **Check your connection** under your name on the web or in **Setup** on the phone. Compare the code with the one shown by MoneyMap Server on the home computer.
- **A change of computer.** After a move or reinstall, the app may ask you to trust a new key before it opens the household. Compare the code **in that prompt** with the one on the new installation before accepting. If the codes differ or you didn't expect the change, stop and check with the owner.
- **Control of the cloud or web app.** The cloud supplies names, email addresses and roles. It could mislabel a request or give an existing member owner privileges. Whoever serves the web app could change its code to send records elsewhere. The phone app is installed separately.
- **Moves with older apps or servers.** A server sends its records to another computer [only with a code](#move-to-another-computer) once an app that can enter one has connected to the household. Before that, the cloud alone decides where they go, and that stays so for a copy that an earlier move left on another computer.
- **What a new computer gets.** It also accepts records from a server that doesn't ask for the code, because older ones can't. So a changed cloud could give a computer that never had your household made-up records, which also let in a device of its own. That device could read what you add or restore there. If the records look wrong after a move, don't restore a backup on that computer. Go back to the old one, which keeps its records.
- **Access to either end.** Someone who can use an approved device may be able to read records or approve another device. The live database on the home computer is unencrypted. Use disk encryption and keep the [backup recovery key](install.md#connect-it-to-your-household) safe.
- **Metadata.** The cloud knows household names and currencies, the time zone that each household was created in, memberships and device lists. It also knows each server's name and version, and when it's online. The tunnel can reveal network addresses, timing and message sizes.

To get share prices, the home computer asks Yahoo Finance about each share that the household has traded, and about what people type when they search for one. Yahoo therefore sees those symbols and the home's internet address, but not how many shares there are or whose they are. The cloud sees none of it.

## People and their devices

Each browser profile or phone app creates a private key that stays on that device. The first device starts a signed list. The first statement defines your **identity** even if that device is removed later. Each addition or removal links to the previous statement and requires a signature from a listed device. The cloud stores and relays the list. See [the identity format](../packages/contract/proto/moneymap/identity/v1/identity.proto).

### Approve or remove a device

1. Sign in on the new device with the same Google account as on your approved device and leave the six digits on screen. Clearing browser storage can make a familiar browser count as new.
2. On an approved device, enter the digits shown on the new one. Only approve a sign-in you started. The devices use [CPace](https://datatracker.ietf.org/doc/draft-irtf-cfrg-cpace/) to check the code without sending it to the cloud. After five wrong attempts, request another code.
3. Open **Your devices** under your name on the web or in **Setup** on the phone to check recent use, rename devices or remove one. You can't remove the last device. Add a second one while you still have access.

Your list applies across households. Owners approve people. You manage your own devices.

Once device checks begin, the server verifies your identity, the signed list and proof that the connecting device holds its key. For a linked session, the cloud also names the device and identity in the token. The server checks those fields when present. Older tokens can omit them, but the proof is still required. The server remembers the newest list it has seen and won't restore a removed device from an older list. Apps also remember the latest list they have seen. A phone that runs out of storage may fall back to an earlier list for the same identity.

Removing a device signs it out of the cloud. The app tries to notify online home servers right away. Each server disconnects the removed device when it learns of the change. If a server was offline or you removed the device you were using, another device on your list passes the change along when it connects.

### Join a household

An owner opens **Household** while connected to the home computer and chooses **Create an invite link**. Send the link privately. Open it in the browser or paste it into the phone app and choose **Ask to join**. The first person to request access claims the link. Unclaimed links expire after three days. The owner checks the requester's email, chooses a role and selects **Admit** on the web or **Let in as …** on Android.

The secret after `#` stays out of the browser's HTTP request. The recipient uses it to sign their identity. The home computer checks that signature against the public key registered when the owner made the link. It accepts the invitation for only one person and identity, up to 30 days after creation. This gives the owner time to answer a pending request. Possession of the link alone doesn't identify the intended recipient.

### Get back in after losing every device

Starting again creates a new identity. Each household still recognizes the old one until it accepts the replacement.

- **With another owner**, ask for a fresh link for your membership. Choose **Ask to rejoin**. The owner checks the request and chooses **Let back in**. You keep your role and the previous identity loses access to that household.
- **As an owner with access to the home computer**, choose **Let an owner back in** in the desktop app or run `moneymap-server recover`. Enter the six-character code on the new device within 10 minutes. It works once. The backup recovery key opens backup files and can't approve devices.
- **If someone else started again with your Google account**, choose **It wasn't me** on an existing device and secure your Google account. Check which households have already accepted the other identity. You need to regain access separately to each of those.
- **If the computer is lost too**, deletion is a last resort. The cloud requires the computer to have been offline and the owner's newest identity to have been current for at least three days. No owner can still have access through their current identity, and no remaining device on a recognized owner's list can have been used in the past three days.

Restoring a backup keeps newer identity and invitation information already on the computer. On a replacement computer an old backup may still list removed devices. Until the server learns of later changes, it relies on the cloud to withhold access tokens from removed devices and replaced identities.

## Move to another computer

The cloud tells the two computers about each other, but it can't have the records sent anywhere by itself. Once an owner starts a move, the new computer shows a six-character code. The owner enters it on an approved device, which sends it to the old computer over the encrypted connection. The cloud never sees it.

The two computers then use CPace to show each other that they know the same code, tied to the connection between them. The old computer sends the records only if that works, so a computer that the cloud put in place of the new one gets nothing. The new computer checks the old one the same way, if that one asks for the code. A computer that already has records of a household that uses the code takes no others without it. An approval is for one move and one guess. After a wrong code, the owner has to enter it again. The new computer tries at most once every three seconds, so guessing its code would take decades.

The old computer takes the owner's role from the cloud. An existing member who was wrongly made an owner could approve a move, but could already read the records.

A move without the old computer's records needs no code, because nothing is copied.

## The keys

| Key                             | Where it is                                                                                      | What it's for                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `channel-key.pem`               | The home computer's data folder. Its public part goes to the cloud                               | What apps encrypt to                              |
| `server-key.pem`                | The home computer's data folder. Its public part is the server's id                              | Proving to the cloud that it's the same computer  |
| `ACCESS_TOKEN_KEYS`             | The cloud. The home computer gets the public parts                                               | Signing the tokens that let people in             |
| A device's key                  | Each browser's IndexedDB, where it can be used but not read, or the phone's keychain             | Proving that it's one of the person's devices     |
| The server's public channel key | Web: `moneymap.server.<household>` in local storage. Phone: `server.<household>` in the keychain | Noticing when a household's home computer changes |

Security codes are 100 bits of the SHA-256 hash of the public key in `channel-key.pem`, so two computers never have the same one in practice.

The cryptography comes from [flynn/noise](https://github.com/flynn/noise), [filippo.io/cpace](https://pkg.go.dev/filippo.io/cpace) and Go's own libraries in the server, and from [noble](https://paulmillr.com/noble/) and the browser in the apps, where the handshake is in [`channel.ts`](../packages/client/src/channel/channel.ts) and CPace in [`cpace.ts`](../packages/client/src/identity/cpace.ts). Both are tested against the same [examples](../packages/contract/testdata). Nobody outside the project has reviewed how MoneyMap uses them.
