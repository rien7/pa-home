# Reaching a daemon from elsewhere: a relay of your own

The daemon listens on its own machine only. To follow it from another network
without keeping an SSH tunnel open, run a relay somewhere both can reach:

```
app ──wss──▶ relay ◀──wss── daemon      both dial out; no open port at home
       sees who is connected and how much, not what is said
```

It is optional, and nobody runs one for you. If it is gone, everything at the
computer goes on as before, and so do tunnels.

## Running the relay

It is `relay/` in this repository: a small Bun server with no dependencies and
nothing to store. It needs a key, a secret of at least 32 characters that your
daemons show it:

```sh
openssl rand -hex 32        # keep it; the daemon is asked for it once
```

With Docker:

```sh
docker build -t pa-home-relay relay
docker run -d --restart unless-stopped --name pa-home-relay \
  -e RELAY_KEY=<the key> -e BEHIND_PROXY=1 -p 127.0.0.1:8787:8787 pa-home-relay
```

or without: `RELAY_KEY=<the key> HOST=127.0.0.1 BEHIND_PROXY=1 bun relay/src/main.ts`.

| Variable | |
|---|---|
| `RELAY_KEY` | required, unless a hub says who may (below) |
| `HUB_URL`, `HUB_TOKEN` | in place of the key: [with a hub](#with-a-hub) |
| `PORT` | 8787 |
| `HOST` | every address |
| `BEHIND_PROXY` | `1`: the last `X-Forwarded-For` says who calls, for the limit per address. Only with a proxy in front that sets it: without one, anybody could write it |

It speaks plain HTTP. **Put it behind something that does TLS** and passes
WebSockets on: the app and the daemon take `wss://` only (`ws://` works for
127.0.0.1, to try it out). With Caddy that is all of the configuration:

```
relay.example.com {
	reverse_proxy 127.0.0.1:8787
}
```

With nginx, pass `Upgrade` and `Connection` on, set `X-Forwarded-For`, and raise
`proxy_read_timeout` above a minute. `GET /health` answers 200.

Run one instance: the two ends of a channel must meet in the same process.

## With a hub

With a key, whoever has it opens any channel. pa-hub, a hub ([hub.md](hub.md)),
knows which channel is whose, and the relay can ask it instead. Each daemon then
has a token of its own, opens only its own channel, and can be shut out without
the others being given a new key.

The hub is `hub/` in this repository, a Bun server with one SQLite file.
Make its tenant and who may call it; each command shows a token, once:

```sh
export DATABASE_PATH=/var/lib/pa-home/hub.db    # the same for the server
bun hub/src/cli.ts init --name me
bun hub/src/cli.ts principal:create --kind service --name relay --scopes relay:check
bun hub/src/cli.ts principal:create --kind daemon --name home --scopes relay:open,push:wake,push:target
```

(`relay:open` is enough for a daemon that makes no phone ring.)

Run it beside the relay, which gets the token of the second command and no
`RELAY_KEY`:

```sh
HOST=127.0.0.1 bun hub/src/main.ts              # port 8788 unless PORT says otherwise
HUB_URL=http://127.0.0.1:8788 HUB_TOKEN=<the relay's token> \
  HOST=127.0.0.1 BEHIND_PROXY=1 bun relay/src/main.ts
```

With Docker, `hub/compose.yml` runs both, and what sends notifications
([hub.md](hub.md#run)).

Both are best behind **one host name**: a daemon then needs one address, and the
proxy tells them apart by path. A hub with a name of its own is given as well,
in the form or with `--hub https://hub.example.com`. All of the Caddy configuration:

```
relay.example.com {
	@hub path /v1/hello /v1/ops/* /v1/changes
	handle @hub {
		reverse_proxy 127.0.0.1:8788
	}
	handle {
		reverse_proxy 127.0.0.1:8787
	}
}
```

On the computer with the agents, 设置 → 电脑 → 中继 → 接上中继 takes
`wss://relay.example.com` and the daemon's token (`pac_…`) in place of the key;
so does `pa-homed relay wss://relay.example.com`. The daemon claims its channel
at the hub and dials the relay. Devices are let in as below, and those that
came through a relay with a key at the same address find the daemon again.

- **To shut a daemon out**: `principal:revoke --id <id>`. It is off within a
  minute and a half, and its channel is nobody else's. Without `--id` the
  command says which there are.
- **Another token for the same daemon**: revoke the old one, make a new one, and
  let go of the channel with `channel:release --channel <channel>` (without it,
  the command says which there are). Until then the app says that the channel is
  another token's.
- **Limits** are the tenant's: `tenant:limits --daemons 10 --per-minute 240`,
  also `--apps` and `--waiting`. Connections that have not shown yet whose they
  are keep to the relay's own.
- While the hub cannot be reached, no new daemon gets in; those that are
  connected stay, and so do their devices.
- The hub knows ids and times: which principal has which channel, and when
  its daemon was last there; with a phone that rings, also its ntfy topic and how
  many things wait. Nothing of what goes through comes to it.

## Using it

1. On the computer with the agents: 设置 → 电脑 → 中继 → 接上中继, with
   `wss://relay.example.com` and the key, or the token of its hub. Without an
   app there: `pa-homed relay wss://relay.example.com`, which asks for it.
2. There, 给一个码 (or `pa-homed pair`). Where the relay is connected, it also
   shows a line that begins with `wss://`. Copy all of it.
3. On the other computer: 设置 → 电脑 → 加一台电脑 → 经中继, and paste it.

The line has the relay's address, the daemon's public key and the code. It is
good for one device and ten minutes; whoever has it in that time gets in, so do
not post it anywhere.

A device is shut out where it was let in: 设置 → 电脑 → 收回. It is cut off at
once. Another relay's address means adding the devices again; another key for
the same relay, or a hub's token in its place, does not.

## What the relay can and cannot do

It sees the addresses that connect, when, how much goes through, and the
channel's number. It cannot read or change what is said, nor pass itself off as
your daemon: the app knows the daemon's key from the line. It can refuse, delay
or cut a connection, as any network can.

- **Two locks.** A device is known by its own key pair, and carries the token it
  got for the code. The daemon checks both, for every request.
- **The relay's key** only lets a daemon open a channel. It does not lead to any
  agent. If it gets out, others can use your relay: set another and give it to
  your daemons.
- **A channel's number** (from the daemon's public key) lets one knock. The
  daemon answers devices it knows and, while a code is good, one that brings it.
- **What is kept where.** The relay: nothing; its log has times and the first
  letters of channel numbers. The daemon: address, relay's key or hub's
  token, and its own key pair in `~/.pa-home/relay.json` (0600), in no backup. Do not copy the
  directory to a second computer and run both: they would push each other off
  the channel, and the app says so. The app: its key pair and tokens in its
  storage.
- **Limits**: 100 daemons, 32 devices each, 120 connections a minute from one
  address, 4 MB waiting for one device.
- A device may do whatever the app on the computer may.

## How it is made

- `relay/src/frames.ts` is what is said to the relay; `sealed/` is what the
  daemon and the app run between them, the same code on both sides.
- The handshake is Noise IK (`Noise_IK_25519_AESGCM_SHA256`) over WebCrypto,
  checked byte for byte against published test vectors. Every connection has
  keys of its own; a message that is changed, repeated or missing ends it.
- Inside go the calls of the local API as they are (`/hello`, `/command`,
  `/events`, …), many at a time. `daemon/src/relay.ts` passes them to the API on
  its machine; `app/data/wire.ts` is the app's end.
- At most 1 MB is under way to a side that has not taken it. A snapshot that
  waits for the one before is replaced by a newer one.
- The app may open `wss://` connections to any host (`app/nsh.json`), as it
  cannot know yours; other requests still go to this machine only.

## Not there

- **A phone app.** Decided against for now. It would use this channel, and need a
  place for keys, push and a way to scan the line. That a phone rings when
  something waits is there without one, through a hub and ntfy
  ([hub.md](hub.md#a-phone-that-rings)).
- **Changes instead of whole snapshots.** Each change sends the whole snapshot,
  sealed but not compressed. On a slow line some are skipped, none are late.
- **Fewer rights for a device** than the app at the computer has.
