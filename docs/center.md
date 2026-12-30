# A center: one server that daemons and devices find each other through

Status: design, nothing of it is built yet.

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
  its wake went through sends it again with the same key.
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
`center init`.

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

**channel** — `{ tenant, channel, principal, claimedAt, seenAt }`. A daemon
claims its channel (made from its public key, as now) the first time, and from
then on only it opens it. Today anyone with the relay's key can take any
channel and push the daemon off it (`replaced`); bound to a principal, the
relay refuses the other one, and `replaced` remains only for the same daemon
copied to a second machine. `seenAt` is written at most every five minutes.

**push** — two entities:

- `target` — `{ tenant, channel, device, via, address, createdAt }`: where one
  device of one channel is woken. `device` is the daemon's number for it,
  nothing that names it. `via` is `ntfy`, `webpush`, `apns`, `fcm` or
  `gateway`; `address` is the topic, subscription or push token. Only the daemon
  sets and removes targets: it is the one that let the device in, and when a
  device is shut out (设置 → 电脑 → 收回) its target goes with it.
  A device gives its address to the daemon through the sealed channel, as one
  more call of the local API.
- `wake` — `{ tenant, channel, count, at, state }`: something waits on this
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
`GET /v1/changes?after=` with `{ seq, uri, op }`. The reactor keeps its last
`seq`; nothing else reads the feed yet.

## The relay

`relay/` stays one package that runs alone, as now. What changes is one
question it asks when a daemon dials in: today "is this the relay's key", then
also "may this token open this channel". It takes an `authorize(token,
channel)` given to `serveRelay`:

- without a center (`RELAY_KEY`, as now): the key, for every channel;
- with one (`CENTER_URL`, `CENTER_TOKEN`): `relay.channel.check`, kept for a
  minute, and the limits that come back are that tenant's.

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

- `daemon/src/center.ts` is the daemon's end: claim its channel, set and remove
  targets, send a wake when the number of open asks changes (a fact; the words
  stay in the app). It is called from where `relay.ts` and `devices.ts` act
  today and fails quietly, as the relay does: the agents do not depend on it.
- Settings → 电脑 → 中继 takes either a relay's key or a center's daemon token.
  `RelayView` says which; that is changed with its mapper and the app in one
  step.
- `~/.pa-home/relay.json` keeps the token in place of the key, 0600, in no
  backup.

## Run

One compose with three services behind one TLS proxy, on a machine both sides
reach:

```
center   bun center/src/main.ts      DATABASE_PATH, PUBLIC_URL     /v1/ops, /v1/changes
relay    bun relay/src/main.ts       CENTER_URL, CENTER_TOKEN      /v1/daemon, /v1/app
push     bun center/src/push.ts      CENTER_URL, CENTER_TOKEN, NTFY_URL | GATEWAY_URL
```

```sh
bun center/src/cli.ts init --name me                 # the tenant and its owner token
bun center/src/cli.ts principal:create --kind daemon --name home --scopes relay:open,push:wake,push:target
bun center/src/cli.ts principal:create --kind service --name relay --scopes relay:check
bun center/src/cli.ts principal:create --kind service --name push --scopes push:send
```

## Many owners, later

What is left when one server holds many owners: a way to make a tenant other
than the CLI, limits on who may, and someone who answers for abuse. Every row
and every call is already a tenant's, the limits are already per tenant and
the relay already asks per channel, so none of the stores or the operations
change.

## Steps

1. `center/`: contract, core with `tenant`, `principal`, `channel`; the CLI;
   tests for scopes, tenants kept apart, claims, idempotency.
2. `relay/`: `authorize`, with the key as before and with the center; tests for
   both, and for a channel another principal claimed.
3. The daemon and the app: a center token in place of a relay key, its claim,
   `RelayView`; `docs/relay.md`.
4. `push`: the store, the reactor with ntfy first, wakes from the daemon,
   targets through the sealed channel. A phone app is not part of this.
5. The gateway, when there is a phone app.
