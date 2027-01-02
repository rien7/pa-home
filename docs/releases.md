# Releases and updates

An installed app asks one address for `latest.json` when it starts and twice a
day. When that names a newer version the app says so; it downloads and installs
only when you press for it. The manifest is signed, and the app takes only what
the key in its package signed: whoever gets into the bucket cannot put anything
into the app. nsh does all of this (`nsh/updater`); the address and the public
key are `updater` in `app/nsh.json`, written when a release is built. A package
built without them takes no updates and says so in 设置.

Every tag `v*` also makes a GitHub release with the packages. Until the update
source below is set up, that is all a tag does: the packages take no updates,
and a newer one is installed by hand. Tags `hub-*` publish the
[hub](hub.md#updated-by-itself), not the app.

## Once, for updates

1. **A key pair.** `nsh keygen update` writes `update.pub` and `update.secret`.
   Keep a copy of the secret somewhere safe: without it, installed apps can never
   be updated again. It is not the open key in `signing/`; that one signs
   extensions and is public.
2. **A bucket** in Cloudflare R2, with a public address (a domain of yours) and an
   API token that may read and write objects in that bucket only.
3. In the repository's settings, under *Secrets and variables → Actions*:

| | Name | |
|---|---|---|
| Secret | `UPDATE_SIGNING_KEY` | what is in `update.secret` |
| Secret | `R2_ACCESS_KEY_ID` | the token's |
| Secret | `R2_SECRET_ACCESS_KEY` | the token's |
| Variable | `UPDATE_PUBLIC_KEY` | what is in `update.pub` |
| Variable | `UPDATE_URL` | the public address of the directory, such as `https://updates.example.com/pa-home` |
| Variable | `R2_ENDPOINT` | `https://<account id>.r2.cloudflarestorage.com` |
| Variable | `R2_BUCKET` | the bucket's name |
| Variable | `R2_PREFIX` | the directory in the bucket (`pa-home` in the example above); none: its top |

The upload speaks plain S3, so another store works with its own endpoint.

## Every time

1. Raise `version` in `app/nsh.json` and in `daemon/package.json`, to the same.
2. Tag it, with what changed as the message (it is shown in the app), and push:

   ```sh
   git tag -a v1.1.0 -m "提醒可以按周重复了"
   git push origin v1.1.0
   ```

`.github/workflows/release.yml` checks the versions, runs `bun run check` while it
builds for Linux (x86_64) and macOS (Apple silicon), then, when both are done and
the check passed, signs and uploads, and makes
the GitHub release of the tag with `pa-home-<version>-<system>.tar.gz`. The jobs
that build see no secret. The archives go up first and `latest.json` last; a
version that is there already is refused. Run by hand (*Run workflow*), it only
builds, and the packages are kept with the run for a week.

No Mac builds the macOS package: on an ARM64 Linux runner the daemon is compiled
for macOS, and nsh packages and signs the app in a macOS guest
([xcodebuild-linux-action-arm64](https://github.com/owngoal-dev/xcodebuild-linux-action-arm64),
which runs macOS's own programs on Linux). On a Mac, `bun run package` does the
same by itself.

iOS is built on a Mac runner (`macos-latest`, Xcode), but not published: an
unsigned build for devices, to see that it builds, and one for the simulator,
kept with the run (`pa-home-<version>-ios-simulator.zip`; unzip it and
`xcrun simctl install booted pa-home.app`). On a phone the app runs no daemon:
it follows the computers it is given, through a relay (设置 → 电脑 → 给一个码
on the computer, and the line it gives on the phone). To install it on a
device it has to be signed with an Apple Developer account's certificate and a
provisioning profile for the app's id: `nsh package --target ios --sign
"Apple Development: …" --profile pa-home.mobileprovision`, on a Mac with Apple
silicon. An app built on this one with native parts of its own (main.tsx's
`startDesk` and `Main`) signs its own.

The first install is by hand: unpack `pa-home-<version>-<system>.tar.gz` from
the same address where you may write. An app in a place it may not write to
offers the download instead.

## What to know

- **macOS** packages are signed ad hoc, not with an Apple Developer ID, so macOS
  blocks one that was downloaded: see below. Updates work, but it may ask for
  permissions again after one. For a Developer ID, sign and notarize in the build
  job (`--sign`, see nsh's packaging guide).
- **The daemon** comes with the app and runs on its own. When an updated app finds
  one here that is older, it puts its own in its place, by itself and once: 现在
  says so, and why if it did not work. First the old daemon begins nothing new:
  messages are kept, and the new one answers them. When its agents' turns and
  calls, a runtime's installer or sign-in and a backup are over, or after five
  minutes, or when you press 现在就换, it ends; what was cut off goes on with the
  new one. A daemon that is a service is started again by launchd or systemd, any
  other by the app. If the app is closed while it waits, the old one goes on as
  before. A daemon newer than the app is left alone. `pa-homed restart` does the same
  in a terminal; `restart now` does not wait.
- **Another computer** is updated from any app that follows it: 设置, that
  computer's card. Its daemon looks at the same `latest.json` twice a day, and
  takes it only with the signature of the key in its package
  (`nsh-updater.json` beside it). Asked to update, it asks the app open there
  to update itself, as above; with none, it starts the app there with
  `--update`, which updates with no window and quits; on Linux with no desktop
  (no `DISPLAY` or `WAYLAND_DISPLAY`: a server) it gets the archive itself,
  checks it against the manifest, unpacks it beside the app and swaps it in,
  as nsh does, which needs the app's directory to be writable. Then it replaces
  itself as above: a service ends with an error and is started again, any
  other starts the new one. A daemon run from its source takes no updates.
- **Moving** to another address: apps look where their own package says. Keep
  the old address answering until every app has a version that names the new one.

## macOS blocks the downloaded app

Apple has not checked the app, so the first time macOS says that it could not
verify it and does not open it. If you trust where you got it from, let it
through once:

1. Unpack it, move `pa-home.app` to where it is to stay, open it, and close what
   macOS says.
2. Open *System Settings → Privacy & Security*, scroll down to *Security* and
   press *Open Anyway*. The button is there for about an hour after you tried.
3. Confirm with your password. From then on it opens like any other app.

Or take the mark of a download off in a terminal, from the app and the daemon in it:

```sh
xattr -dr com.apple.quarantine /Applications/pa-home.app
```

Apple describes the first way in
[Open a Mac app from an unknown developer](https://support.apple.com/guide/mac-help/mh40616/mac).

## By hand

To build a package that updates by hand:

```sh
UPDATE_URL=… UPDATE_PUBLIC_KEY=… bun scripts/release.ts configure   # changes app/nsh.json
bun run package
```
