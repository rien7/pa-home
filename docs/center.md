# A center: one server that daemons and devices find each other through

Status: the core, its command line, the relay's end and the daemon's are built
(steps 1 to 3 below). `push` is not: its operations are in the contract and
answer `not_found`, and there is no reactor and no gateway yet.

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
| Reactor (outside calls) | the push sender: reads the change feed, calls APNs / FCM / ntfy / a gateway | its own process |
| Client | the daemon (a principal); apps and devices (not principals: they knock at a channel, as now) | elsewhere |

```
 app / phone ──wss /v1/app?channel=──▶ relay ◀──wss /v1/daemon?channel= ── daemon
                                         │  (Bearer: the daemon's principal token)
                                         │ POST /v1/ops/relay.channel.claim
                                         ▼                                    │
                                  center core (SQLite) ◀── POST /v1/ops/push.* ┘
                                         │ GET /v1/changes?after=
                                         ▼
                                   push reactor ──▶ APNs / FCM / ntfy / gateway ──▶ phone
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
| `push:target` | daemon | set and remove where its devices are woken |
| `relay:check` | relay | ask whether a daemon may open a channel |
| `push:send` | reactor | read wakes and say what became of them |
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
one, and `replaced` remains only for the same daemon copied to a second machine. `seenAt` is written at most every five minutes; the
relay says that the daemon is there (`relay.channel.seen`) when it connects and
at most once a minute after. `channel:release` deletes the binding, and the next
principal to claim the channel has it.

**push** — two entities:

- `target` — `{ tenant, channel, device, via, address, createdAt }`: where one
  device of one channel is woken. `device` is the daemon's number for it,
  nothing that names it. `via` is `ntfy`, `webpush`, `apns`, `fcm` or
  `gateway`; `address` is the topic, subscription or push token. Only the daemon
  sets and removes targets: it is the one that let the device in, and when a
  device is shut out (设置 → 电脑 → 收回) its target goes with it.
  A device gives its address to the daemon through the sealed channel, as one
  more call of the local API.
- `wake` — `{ id, tenant, channel, count, at, state }` (`id` is what
  `push.wake.mark` names): something waits on this
  channel, `count` things in all. No words: what the phone shows is the
  phone app's. `state` is `waiting`, `sent` or `failed`; a newer wake replaces
  one not yet sent for the same channel.

Operations (all that there is):

```
relay.channel.claim   daemon   { channel }                       → channel
relay.channel.check   relay    { channel, token }                → { principal, tenant, limits } | 403
relay.channel.seen    relay    { channel }                       → channel
push.target.set       daemon   { channel, device, via, address } → target
push.target.remove    daemon   { channel, device }               → { removed }
push.target.list      daemon   { channel }                       → target[]
push.wake.send        daemon   { channel, count }                → wake
push.wake.list        reactor  { after, limit }                  → { items, nextCursor }
push.wake.mark        reactor  { id, state }                     → wake
```

The change feed is agent-center's: a `seq` that only grows, and
`GET /v1/changes?after=` with `{ seq, uri, op }`. It takes the scope `push:send`,
as it names channels, and a channel's number lets one knock. That a daemon was
seen is not in it: nobody waits for that, and it would be most of the feed. The
reactor keeps its last `seq`; nothing else reads the feed yet.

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

It reads `push.wake.list` after its last `seq`, sends each wake to the targets
of its channel and marks it. What it sends is the count and the channel's first
letters, so the phone knows which daemon to ask.

APNs and FCM need the credentials of whoever publishes the phone app. An
owner's own center therefore sends to ntfy or Web Push itself, and for APNs /
FCM forwards to a gateway (`via: "gateway"`) that holds them and keeps nothing.
The gateway is the one part that is many owners' from the start; it sees a push
token, a count and a time.

## The daemon

- `daemon/src/center.ts` is the daemon's end: it claims the channel; with `push`
  it will set and remove targets and send a wake when the number of open asks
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

Three services behind one TLS proxy, on a machine both sides reach. How the
first two are set up is in [relay.md](relay.md#with-a-center):

```
center   bun center/src/main.ts      DATABASE_PATH                 /v1/ops, /v1/changes
relay    bun relay/src/main.ts       CENTER_URL, CENTER_TOKEN      /v1/daemon, /v1/app
push     bun center/src/push.ts      CENTER_URL, CENTER_TOKEN, NTFY_URL | GATEWAY_URL
```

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

## Steps

The first three are done.

1. `center/`: contract, core with `tenant`, `principal`, `channel`; the CLI;
   tests for scopes, tenants kept apart, claims, idempotency.
2. `relay/`: `authorize`, with the key as before and with the center; tests for
   both, and for a channel another principal claimed.
3. The daemon and the app: a center token in place of a relay key, its claim,
   `RelayView`; `docs/relay.md`.
4. `push`: the store, the reactor with ntfy first, wakes from the daemon,
   targets through the sealed channel. A phone app is not part of this.
5. The gateway, when there is a phone app.
