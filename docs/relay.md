# Reaching the agents from a phone: a shape

Nothing here is built. It says what a relay and a phone app would be, what of it
is there already, and what has to be decided first.

## What is there

- A device gets in with a one-time code and has a token of its own that is
  listed and taken back (设置 → 电脑). The daemon keeps only its hash.
- The app follows several daemons and works at a phone's width.
- The daemon listens on 127.0.0.1 only. Another machine is reached by an SSH
  tunnel, which a phone does not keep open.
- When the app is closed, only a messenger (Telegram, WeChat) tells you that
  something waits.

## The shape

```
phone app ──wss──▶ relay ◀──wss── daemon      both dial out; no open port
              sees who is connected and how much, not what is said
```

- **Relay.** A small service that joins two connections with the same channel
  number and passes sealed frames on. It keeps nothing but channel numbers, the
  public keys that may use each, and a push address per device. If it is gone,
  the app at the computer goes on as now.
- **Sealed end to end.** The daemon and the phone each have a key pair. The code
  on the daemon's screen becomes a QR code with the relay's address, the channel
  and the daemon's public key, so the relay cannot put itself between them. An
  established handshake is used (Noise IK), not one of our own.
- **The same protocol inside.** `/hello`, `/command`, `/events` and the rest go
  through as they are; the token stays as the second lock and as what is taken
  back. The API is not put on the internet by itself.
- **Less data.** Today every change sends the whole snapshot. For a phone the
  daemon sends the first one whole and then only what changed, and asks and
  chats before journals. The same change helps the desktop.
- **Notifications.** The daemon tells the relay "something waits" for a device;
  the relay sends a push with no content; the phone fetches what it is and shows
  it. Apple and Google learn that something came, not what.
- **What a phone may do.** Answer, read, write to an agent, pause. Not: install
  runtimes or plugins, approve what a plugin runs, change backups, let other
  devices in. This is a role on the device's row, checked by the daemon.

## The phone app

nsh builds for iOS and Android, so it can be this app with fewer pages: 现在,
对话, 任务 and 提醒, with the rest behind 更多. nsh 0.11.1 has no module for the
system's key store, for push, or for scanning a code: each needs a small native
module of ours. Extensions would have to be left out on iOS until it is clear
that the store takes them.

## The way there

1. Changes instead of whole snapshots, and roles for devices. Useful without a relay.
2. The relay and the sealed channel, tried between two desktops.
3. The phone app without push.
4. Push.

## To decide

1. Who runs the relay: we do for everyone, each owner runs their own, or both?
   Running it for others brings cost, abuse and a privacy statement.
2. Is a relay wanted at all? A private network (Tailscale and the like) needs
   none, but the owner has to set it up, and there is no push.
3. Which platform first, iOS or Android? Under whose developer account, and
   with which app id (`com.example.pahome` is a placeholder)?
4. In the stores, or TestFlight and an APK for a few people?
5. May a phone do everything the desktop does, or the shorter list above?
6. Is a push without content enough, or should it show the question? That needs
   an extension of the notification on iOS that opens the sealed text.
