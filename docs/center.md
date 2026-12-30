# A center: one server that daemons and devices find each other through

Status: the core with its command line, the relay's end, the reactor, and the
daemon's end with its settings in the app are built. Of the ways to push there
is ntfy only (Steps, below). To have a phone ring, see [A phone that
rings](#a-phone-that-rings).

Today a daemon is reached from elsewhere through an SSH tunnel or through a
relay the owner runs (`docs/relay.md`). The center is the next step: a server
that also knows which channels are whose, and wakes a device when something
waits. It is run by one owner first; everything in it carries a tenant, so one
server can later hold many owners without changing its shape.

It borrows its shape from agent-center (contract first, principals with
scopes, a change feed, stores in one process and everything with long
connections or outside calls in its own), and keeps what pa-home already
promises:

- **It reads nothing that is said.** What goes between an app and a daemon is
  sealed end to end (`sealed/`), as now. The center keeps ids, times and counts.
- **Nothing depends on it.** Without it the agents, the app at the computer,
  tunnels and a plain relay go on as before.
- **It knows nothing of pa-home.** No `Snapshot`, `Command` or agent appears in
  it. pa-home changes its protocol without touching the center, and the center
  could carry another program's channels.

## The parts

agent-center sorts everything into four kinds. The center has the same four:

| Kind | Here | Where it runs |
|---|---|---|
| Store | `tenant`, `principal`, `channel`, `push` | `center/` core: one process, one SQLite |
| Service (long connections) | the relay: `relay/` as it is, with who may open a channel asked of the core | its own process |
| Reactor (outside calls) | the push sender: asks which wakes are due and calls ntfy; later also Web Push and a gateway | its own process |
| Client | the daemon (a principal); apps and devices (not principals: they knock at a channel, as now) | elsewhere |

```
 app / phone ──wss /v1/app?channel=──▶ relay ◀──wss /v1/daemon?channel= ── daemon
                                         │  (Bearer: the daemon's principal token)
                                         │ POST /v1/ops/relay.channel.claim
                                         ▼                                    │
                                  center core (SQLite) ◀── POST /v1/ops/push.* ┘
                                         ▲
                                         │ POST /v1/ops/push.wake.due, .mark
                                   push reactor ──▶ ntfy ──▶ phone
```

The relay and the reactor are principals of the core like any client
(`kind: "service"`), and reach it over HTTP only. None of the three imports
another's code; they share `center/src/contract.ts`.

## The contract

`center/src/contract.ts` is the whole public API: types only, no IO, no runtime
imports, by the same rule as `protocol/`. The daemon, the relay and the reactor
import it; the core implements it.

From agent-center, as they are:

- Every operation is `POST /v1/ops/<domain>.<noun>.<verb>`, a JSON body in and
  out. Queries have no side effects.
- Errors are `{ "error": { "code", "message", "details"? } }` with `validation`
  400, `unauthorized` 401, `forbidden` 403, `not_found` 404, `conflict` 409,
  `too_large` 413, `internal` 500.
- Commands take an `Idempotency-Key`; the same key with the same input gives the
  first answer again, with another input `conflict`. A daemon that is not sure
  its wake went through sends it again with the same key. An answer is kept for
  a day; a call that failed is not remembered, and is tried anew.
- A command answers with what it changed, or a count, never `{ ok: true }`.
- Changes are additive: a new field has a default or is nullable; a change of
  meaning is a new name, and the old one stays until every client moved.
- Handlers are synchronous, inside one transaction, and call nothing outside.

Not taken: undo, the timeline and its search, links, MCP. They are for data an
owner reads and an AI works with; the center has none. Not taken either: zod.
The contract is plain types and the core checks input by hand, as
`relay/src/frames.ts` does, so the center has no dependencies, like the relay.

## Stores

Every row has `tenant`. The tenant of a call is its principal's, never what the
input says.

**tenant** — `{ id, name, limits, createdAt }`. `limits` are those the relay
has as constants today (daemons, devices per daemon, waiting bytes,
connections a minute), now per tenant. One owner's center has one, made by
`center init`, which is refused a second time: the other commands are about the
one there is. `tenant:limits` changes them.

**principal** — `{ id, tenant, name, kind, scopes, createdAt }` and tokens of
which only the SHA-256 is kept, as in agent-center. Kinds: `owner` (the CLI),
`daemon`, `service` (the relay, the reactor). Scopes:

| Scope | Who | Lets it |
|---|---|---|
| `relay:open` | daemon | claim channels and open them at the relay |
| `push:wake` | daemon | say that something waits on its channels |
| `push:target` | daemon | set and remove where its channels wake somebody |
| `relay:check` | relay | ask whether a daemon may open a channel |
| `push:send` | reactor | read wakes with their targets, and say what became of them |
| `*` | owner | everything in its tenant |

`principal:revoke` deletes a principal's tokens. Its channels stay its own, so
nobody else gets them by that, and nobody opens them until `channel:release`.
Without an id or a channel both commands say which there are.

**channel** — `{ tenant, channel, principal, claimedAt, seenAt }`. A daemon
claims its channel (made from its public key, as now) the first time, and from
then on only it opens it. It claims before it dials the relay: `check` is a
question and claims nothing, and says no for a channel that is nobody's. A
relay knows a channel by its number alone, so there is one of each number
across all tenants, and one that is taken is a `conflict` whoever has it.
Without a center anyone with the relay's key can take any channel and push the
daemon off it (`replaced`); bound to a principal, the relay refuses the other
one, and `replaced` remains only for the same daemon copied to a second machine.
`seenAt` is written at most every five minutes; the relay says that the daemon
is there (`relay.channel.seen`) when it connects and at most once a minute
after. `channel:release` deletes the binding, and the next principal to claim
the channel has it, without the targets it had: they were another's, and are
set anew.

**push** — two entities. Both are for the principal that claimed the channel;
to any other, in the same tenant too, the channel is `not_found`.

- `target` — `{ tenant, channel, device, via, address, text, createdAt }`: one
  place where the channel wakes somebody.
  - `device` is the daemon's own number for the target. It need not be a device
    the daemon let in: a phone that follows an ntfy topic is none. The same
    number set again is the same target with a new address and text.
  - `via` is `ntfy`. The contract also names `webpush`, `apns`, `fcm` and
    `gateway`, which are refused (`validation`) until something sends them:
    a wake would wait for them for nothing.
  - `address` is the topic, `https://<server>/<topic>`; `http` for 127.0.0.1
    only, to try it out.
  - `text` is what is shown, 1 to 200 characters with `{count}` among them. The
    app chooses the words and the daemon passes them on; the center puts the
    number in and reads nothing of it.
- `wake` — `{ id, tenant, channel, count, at, state }`: something waits on this
  channel, `count` things in all. 0 is one too: nothing waits any more. `state`
  is `waiting`, `sent` (every target took it) or `failed` (one did not). A newer
  wake replaces one not yet sent for the same channel. It has another `id`, so
  that one being sent just then is not taken for the newer. What became of a
  wake is kept for a week.

Operations (all that there is):

```
relay.channel.claim   daemon   { channel }                       → channel
relay.channel.check   relay    { channel, token }                → { principal, tenant, limits } | 403
relay.channel.seen    relay    { channel }                       → channel
push.target.set       daemon   { channel, device, via, address, text } → target
push.target.remove    daemon   { channel, device }               → { removed }
push.target.list      daemon   { channel }                       → target[]
push.wake.send        daemon   { channel, count }                → wake
push.wake.due         reactor  { after?, limit? }                → { items: { wake, targets }[], nextCursor }
push.wake.list        reactor  { after?, limit? }                → { items, nextCursor }
push.wake.mark        reactor  { id, state }                     → wake
```

The change feed is agent-center's: a `seq` that only grows, and
`GET /v1/changes?after=` with `{ seq, uri, op }`. It takes the scope `push:send`,
as it names channels, and a channel's number lets one knock. That a daemon was
seen is not in it: nobody waits for that, and it would be most of the feed. A
wake is (`push.wake/<id>`: made, marked, replaced), a target is not. Nothing
reads the feed yet: the reactor asks what is due, which is all it needs to know
also after it was away.

## The relay

`relay/` stays one package that runs alone, as now. What changes is one
question it asks when a daemon dials in: today "is this the relay's key", then
also "may this token open this channel". It takes an `authorize(token,
channel)` given to `serveRelay`:

- without a center (`RELAY_KEY`, as now): the key, for every channel;
- with one (`CENTER_URL`, `CENTER_TOKEN`): `relay.channel.check`, kept for a
  minute, and the limits that come back are that tenant's. Only a yes is kept: a
  daemon that was refused may have claimed its channel since.

A daemon that is there is asked about again with what it says (a beat comes
every 25 seconds) once the minute is over. One that may no longer open its
channel is closed with `CODE.key` (4401), so a revoked principal is off within a
minute and a half. When the center does not answer, a new daemon is closed with
`CODE.away` (4404), which it takes for a relay that is not reached and tries
again, and those that are there stay.

The frames, the sealed channel and the app's end do not change. A daemon that
moves from a plain relay to a center keeps its key pair and its channel, so its
devices find it again.

## The reactor

`center/src/push.ts` asks `push.wake.due` every few seconds: the wakes that
wait, each with the targets of its channel. That is a query of its own because
the reactor holds `push:send` alone and cannot change a target. It POSTs each
target's `text`, with the number in it, to the topic, and nothing else: no
channel, no name, no header of its own. Then it marks the wake.

- Taken by every target, a wake is `sent`. An answer that is a no (anything that
  is neither 2xx, 429 nor 5xx, a redirect too) makes it `failed`, and is not asked
  for again.
- A 5xx, a 429, or a server that is not reached, is tried again after 5 seconds and
  then ever later, eight times in all, which is some ten minutes; then it is
  `failed`. A 429 that says how long (`Retry-After`) is waited for that long, but
  no longer than the longest wait there is, five minutes. Targets that took it are
  not sent it again.
- A count of 0 is not sent to an ntfy topic: whatever comes there makes the phone
  ring. The wake is `sent` all the same; it has done its work once it took the
  place of one that waited.
- What is marked is not sent again. How far one is that is not marked yet is only
  in memory: a reactor that ends just then sends it again when it is back.
- Without the center it goes on asking.

**What an ntfy server sees**: the topic, the text with its number, and when. Who
knows a topic's name can read it and write to it, so the name is a secret: a
long random one, and in no log here. Better is an ntfy of your own
([docs.ntfy.sh/install](https://docs.ntfy.sh/install/)); ntfy.sh is somebody
else's. A server that asks for a sign-in to write to a topic cannot be used yet.
On iPhones an ntfy of your own is woken through ntfy.sh (`upstream-base-url`),
which then sees that something came, not what.

APNs and FCM need the credentials of whoever publishes the phone app. For those
the reactor will forward to a gateway (`via: "gateway"`) that holds them and
keeps nothing. The gateway is the one part that is many owners' from the start;
it sees a push token, a count and a time.

## The daemon

- `daemon/src/center.ts` has every call the daemon makes to a center: the claim,
  for `relay.ts`, and targets and wakes, for `push.ts`. What fails is in the log
  and is tried again, ever later, at most every five minutes: the agents do not
  depend on it.
- Settings → 电脑 → 中继 takes an address and either a relay's key or a center's
  daemon token, told by its `pac_`. `RelayView.by` says which.
- There is one address: relay and center are behind one host name, and the proxy
  tells them apart by path. `wss://host` is the relay, `https://host` the center.
- Before each dial it claims its channel, then shows the relay the same token. A
  `conflict` is a state of its own (`taken`): it asks again every five
  minutes, in case the channel was released, and never gets it from whom it is.
  A center that is not reached is `unreachable`, tried again as a relay is.
- `~/.pa-home/relay.json` keeps the token in place of the key, 0600, in no
  backup.
- **Targets** are kept in `host.db` (`push_targets`), also without a center: the
  address, the words, and the device it was added from, if not the app on the
  same computer. Its number there is `device` at the center. They are in no
  backup. The app makes the topic and the words (`push_target_add`), and lists
  them from `Snapshot.pushTargets`.
- Each time the daemon is connected by a center it reads `push.target.list` and
  makes it the same as its own: what is missing or differs is set, what is too
  many is removed. What is added or removed after that goes there at once.
- A device that is shut out takes its targets along, here and at the center. One
  that is let in again by the same key keeps them.
- **Wakes**: the number of open asks, as on the app's icon, once it stayed for two
  seconds. It goes to `push.wake.send` when it is more than the owner knows of, or
  when it came down to 0, which takes the place of a wake not sent yet. When it
  came down to another number nothing is sent, and that is the number they know
  of: from 3 to 2 is quiet, and 3 after that rings again. The `Idempotency-Key`
  stays the same until the center has it. Without a target nothing is sent. When
  the daemon is connected again the same holds for the number there is then; one
  that just started does not know what was told, and sends it once.
- The owner's settings hold: with 不通知 nothing is sent, and what changed
  meanwhile is not made up for. Within quiet hours nothing is sent; at their end
  the number is, once, if it is more than 0.
- With a relay's key no center is ever called. Leaving a center (another relay,
  or none) leaves the targets there; without wakes they do nothing.

## A phone that rings

1. Run a center, a relay and push ([Run](#run)). The daemon's token needs
   `relay:open,push:wake,push:target`; with `relay:open` alone it is connected,
   and no phone rings. The app says so: the center's `forbidden`, or
   `unauthorized`, is `pushRefused` in the snapshot until the center takes it. A
   channel is its token's, so before another token can have it:
   `channel:release` ([relay.md](relay.md#with-a-center)).
2. On the computer with the agents: 设置 → 电脑 → 中继, with the address and that
   token.
3. Install ntfy on the phone: [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy),
   also on F-Droid, or [iPhone](https://apps.apple.com/us/app/ntfy/id1625396347).
4. In the app: 设置 → 手机提醒 → 加一个手机提醒. The server is ntfy.sh unless you
   give your own.
5. Scan what it shows. On Android the code is an `ntfy://` link, which opens ntfy
   and subscribes. ntfy for iPhone has no such link: there the code opens the
   topic's page, and its name, the end of the address, goes into ntfy by hand,
   with your own server under "Use another server".

**The topic is the key.** Whoever knows its name can read how many things wait
for you, and can write there, so a notification can be forged: it is no proof
that something waits, and nothing is ever answered through it. The app makes a
name of 128 random bits. Do not post it; when it got out, remove the one and add
another. Everybody who can use the app at this daemon sees it, a device you let
in too.

**ntfy.sh is somebody else's server.** It sees the topic, the text with its
number, and when. An ntfy of your own is better
([docs.ntfy.sh/install](https://docs.ntfy.sh/install/)); for iPhones it needs
`upstream-base-url` ([The reactor](#the-reactor)).

## Run

Three processes behind one TLS proxy, on a machine both sides reach:

| | Command | Set up with | Port, and what the proxy sends there |
|---|---|---|---|
| center | `bun center/src/main.ts` | `DATABASE_PATH`, `PORT`, `HOST` | 8788: `/v1/ops/*`, `/v1/changes` |
| relay | `bun relay/src/main.ts` | `CENTER_URL`, `CENTER_TOKEN`, `BEHIND_PROXY` | 8787: everything else |
| push | `bun center/src/push.ts` | `CENTER_URL`, `CENTER_TOKEN`, `POLL_MS` (3000), `HEALTH_PORT` | none |

`GET /healthz` at the center reads its database and answers 503 when it cannot;
`/health` there and at the relay says only that the process answers. Push has no
port unless `HEALTH_PORT` gives it one, for its own machine alone: `/healthz`
there says that it goes on asking. That its token is a good one, its log says.

The proxy's configuration, and the first two without Docker, are in
[relay.md](relay.md#with-a-center). With Docker there are two ways. Both have
the same three services, and the proxy stays outside:

- **`center/compose.yml`** builds the images from a checkout, and changes when
  you say so. For any machine, and for trying it out.
- **`deploy/`** runs the image this repository publishes and [follows it by
  itself](#updated-by-itself). For a server with systemd and a proxy that is in
  Docker too.

Use one of them on a machine, not both: they share their name, `pa-home-center`,
and with it the volume with the database. That also makes it easy to go from the
first to the second: `docker compose down` in `center/` (without `-v`), then
install the second and take over the two tokens from `center/.env`. Principals
and channels are still there.

### Built here

The tokens come from the center itself, so it is begun with that:

```sh
cd center
docker compose build
alias center='docker compose run --rm center bun src/cli.ts'
center init --name me
center principal:create --kind service --name relay --scopes relay:check
center principal:create --kind service --name push --scopes push:send
center principal:create --kind daemon --name home --scopes relay:open,push:wake,push:target
```

Each shows a token, once. Those of the relay and of push go into `center/.env`
(`chmod 600`; git does not take it), the last one into the daemon's settings:

```
RELAY_TOKEN=pac_…
PUSH_TOKEN=pac_…
```

Then `docker compose up -d`. The database is in the volume `data`. A daemon that
was made with `relay:open` alone cannot use `push`: it needs a token with all
three scopes, as above.

### Updated by itself

A tag `center-*` makes GitHub build one image with all three in it,
`ghcr.io/rien7/pa-home-center`. About once a minute the server looks at what
`production` is there and, when that is new, runs it by its digest.

It takes Linux on x86-64 with systemd, Python 3, Docker with Compose v2, and a
proxy (Caddy here) in a Docker network named `edge`.

**The first release.** Tag it as below. GHCR makes a new package private: on
GitHub, under the package's *Package settings → Change visibility*, make it
public. That cannot be taken back, and there is nothing in the image that is not
in this repository. To keep it private, log the server in instead, as root, with
a classic token that has `read:packages`: `sudo docker login ghcr.io -u <you>`.

**Install.** From a checkout, which is not needed afterwards:

```sh
sudo python3 deploy/install.py
sudo systemctl start pa-home-center-auto-deploy.service
curl --fail http://127.0.0.1:18788/healthz
```

All of it is in `/etc/pa-home-center`, which only root can enter. The center now
runs alone, as the other two have no tokens yet. The command line is in its
container:

```sh
sudo -i
cd /etc/pa-home-center
export APP_IMAGE=$(python3 -c 'import json; print(json.load(open("state.json"))["current"]["image"])')
alias center='docker compose exec center bun center/src/cli.ts'
center init --name me
center principal:create --kind service --name relay --scopes relay:check
center principal:create --kind service --name push --scopes push:send
center principal:create --kind daemon --name home --scopes relay:open,push:wake,push:target
nano .env                                          # RELAY_TOKEN and PUSH_TOKEN, as above
systemctl start pa-home-center-auto-deploy.service
docker compose logs --tail 20 relay push           # a token that is not good is said here
```

`APP_IMAGE` is needed for every `docker compose` there. Whenever `.env` or
`compose.yaml` is changed, the next look puts it to work; a service whose token
is taken out is removed.

**The proxy.** Both are in the network `edge`, under names of their own. In the
shared Caddyfile, then reload Caddy:

```
relay.example.com {
	@center path /v1/ops/* /v1/changes
	handle @center {
		reverse_proxy pa-home-center:8788
	}
	# WebSockets, sealed: nothing to compress, and nothing may be held back.
	handle {
		reverse_proxy pa-home-relay:8787 {
			flush_interval -1
		}
	}
}
```

No `encode` for the whole site; where it is wanted, it goes into the first
`handle`. `curl --fail https://relay.example.com/health` is answered by the
relay. The center's `/healthz` is for the machine itself: from outside it is a 404.

**Notifications.** To be told on an iPhone when a new release runs, put a
[Bark](https://bark.day.app) key into `/etc/pa-home-center/notify.json`
(`chmod 600`); `url` is what a tap opens, and may be left out:

```json
{ "device_key": "…", "url": "https://relay.example.com" }
```

It is sent when all that runs is healthy, and tried five times at most. Whether
it gets through changes nothing about the release.

**Then turn it on:**

```sh
sudo systemctl enable --now pa-home-center-auto-deploy.timer
```

**A release**, from then on, is a tag on a commit that is in main:

```sh
git switch main && git pull
git tag center-2026-01-31 && git push origin center-2026-01-31
```

When the workflow *Publish the center* is through, its summary has the revision
and the digest. A minute or two later they are under `current` on the server:

```sh
sudo cat /etc/pa-home-center/state.json
sudo journalctl -u pa-home-center-auto-deploy.service -n 50 --no-pager
```

**When a release fails.** The center is started first, and the relay and push
when it is healthy. One that does not get healthy within two minutes is stopped:

- **the center**: the relay and push stay as they were, with the image from
  before. The old center is not simply put back, as the database may have been
  changed for the new version already.
- **the relay or push**: only that one. The center and the other go on with the
  new image.

Either way `state.json` has the release under `failed`, with the `services` it
was, and nothing is tried again, not even a newer release. Look into it
(`docker compose logs push`, say; the image for `APP_IMAGE` is then under
`failed`), publish a repaired release if it takes one, and then:

```sh
sudo python3 /etc/pa-home-center/auto-deploy.py --retry
```

The script and `compose.yaml` in `/etc/pa-home-center` are copies; a release does
not change them. When `deploy/` has changed, run `install.py` again: tokens,
state and the Bark key stay. Never `docker compose down -v`: the database is in
the volume.

### The command line

Without Docker:

```sh
bun center/src/cli.ts init --name me                 # the tenant and its owner token
bun center/src/cli.ts principal:create --kind daemon --name home --scopes relay:open,push:wake,push:target
bun center/src/cli.ts principal:create --kind service --name relay --scopes relay:check
bun center/src/cli.ts principal:create --kind service --name push --scopes push:send
bun center/src/cli.ts principal:revoke --id <id>              # its token is good for nothing
bun center/src/cli.ts channel:release --channel <channel>     # the next to claim it has it
bun center/src/cli.ts tenant:limits --daemons 10 --per-minute 240    # also --apps, --waiting
```

## Many owners, later

What is left when one server holds many owners: a way to make a tenant other
than the CLI, limits on who may, and someone who answers for abuse. Every row
and every call is already a tenant's, the limits are already per tenant and
the relay already asks per channel, so none of the stores or the operations
change. What has to be settled first is under Open.

## Open

- **A claim does not prove that one has the channel's private key.** Who knows
  the number, a device or a relay, can claim it first, and the daemon is told it
  is taken. With one owner that is a `channel:release` away. Before there are
  many, a claim has to answer a challenge: the center seals a number to the
  X25519 public key the channel is made from, and only its daemon can open it.
- **One relay for many tenants.** A call's tenant is its principal's, so a relay
  may ask only about daemons of its own. The relay counts each tenant's daemons
  and connections apart already; what is missing is a principal that may ask
  `relay.channel.check` for all tenants, and who may make one.
- **Where the reactor may be sent.** It POSTs to whatever https address a daemon
  gives, on its own network too, which an ntfy of one's own may need. With many
  owners that has to be a list of servers, or public addresses only.

## Steps

The first four are done.

1. `center/`: contract, core with `tenant`, `principal`, `channel`; the CLI;
   tests for scopes, tenants kept apart, claims, idempotency.
2. `relay/`: `authorize`, with the key as before and with the center; tests for
   both, and for a channel another principal claimed.
3. The daemon and the app: a center token in place of a relay key, its claim,
   `RelayView`; `docs/relay.md`.
4. `push`: the store, the reactor with ntfy first, targets and wakes from the
   daemon, 手机提醒 in the app's settings; a device adds its own through the sealed
   channel. A phone app is not part of this.
5. The gateway, when there is a phone app.
