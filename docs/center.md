# A center: one server that daemons and devices find each other through

Status: the core with its command line, the relay's end, the daemon's claim, and
`push` in the center with its reactor are built. No daemon sets a target or
sends a wake yet, and of the ways to push there is ntfy only (Steps, below).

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

- `daemon/src/center.ts` is the daemon's end: it claims the channel; later it
  will also set and remove targets and send a wake when the number of open asks
  changes (a fact; the words stay in the app). It is called from where `relay.ts`
  and `devices.ts` act and fails quietly, as the relay does: the agents do not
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

## Run

Three processes behind one TLS proxy, on a machine both sides reach:

| | Command | Set up with | Port, and what the proxy sends there |
|---|---|---|---|
| center | `bun center/src/main.ts` | `DATABASE_PATH`, `PORT`, `HOST` | 8788: `/v1/ops/*`, `/v1/changes` |
| relay | `bun relay/src/main.ts` | `CENTER_URL`, `CENTER_TOKEN`, `BEHIND_PROXY` | 8787: everything else |
| push | `bun center/src/push.ts` | `CENTER_URL`, `CENTER_TOKEN`, `POLL_MS` (3000) | none |

The proxy's configuration, and the first two without Docker, are in
[relay.md](relay.md#with-a-center). With Docker, `center/compose.yml` runs all
three; the proxy stays outside. The tokens come from the center itself, so it is
begun with that:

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

The command line, without Docker:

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

The first three are done, and of the fourth the center's side: the store and the
reactor.

1. `center/`: contract, core with `tenant`, `principal`, `channel`; the CLI;
   tests for scopes, tenants kept apart, claims, idempotency.
2. `relay/`: `authorize`, with the key as before and with the center; tests for
   both, and for a channel another principal claimed.
3. The daemon and the app: a center token in place of a relay key, its claim,
   `RelayView`; `docs/relay.md`.
4. `push`: the store, the reactor with ntfy first, wakes from the daemon,
   targets through the sealed channel. A phone app is not part of this.
5. The gateway, when there is a phone app.
