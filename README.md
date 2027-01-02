# pa-home

A desktop GUI for personal agents built on [`@rien7/agent`](https://www.npmjs.com/package/@rien7/agent).

```
protocol/  the wire types between daemon and app (pure, no IO)
daemon/    hosts the agents (kit + oar runtimes) and serves them on 127.0.0.1
app/       the nsh desktop app; also the Seji design project (app/design)
relay/     joins a daemon and an app that are not on one network; optional, yours to run
hub/       pa-hub: knows which daemon may open which channel at a relay; optional too
deploy/    runs the published image of both on a server, and follows it by itself
sealed/    the encrypted channel the two have through it, the same code on both sides
examples/  a made-up plugin, and an extension that shows its data in the app
plugins/   plugins to install, with their index: a source the app can be given
```

The daemon owns the agents: their inboxes, tasks, journals and reminders. It
sends the app a `Snapshot` over a WebSocket whenever something changes and
takes `Command`s back (answer an ask, write to an agent, stop or add to a task).
The app keeps no agent state of its own; closing it changes nothing.

## Run

```sh
bun install
bun run demo                 # two agents on a scripted runtime, no model needed:
                             #   a message becomes a task; one with ？ asks you back;
                             #   提醒… sets a reminder, 记住… a note, 发… a notice
                             #   that waits for your approval
cd app && nsh run App.tsx    # the window
```

For real agents, open the app: with no daemon to reach, it starts the one it
ships, or the one that last ran here from source (`launch.json` in the
daemon's directory says where that is), so run `bun run daemon` once first
when working from source. The daemon goes on when the app is closed. In a
terminal:

```sh
bun run daemon                    # in this terminal, until ctrl-c
bun run daemon start              # in the background; also stop, restart, status
bun run daemon service install    # at every login, and again when it crashes:
                                  #   launchd on macOS, systemd --user on Linux
bun run daemon service uninstall
```

When something waits for you and the app is not in front, it sends a system
notification that opens the ask, and shows how many are open on its icon. That
needs the app running, not the daemon alone.

The 设置 page holds what is the same for all agents: your name, time zone and
language (told to each agent, from its next turn on), when the app may notify,
what the runtimes may do unasked, and whether the daemon starts at login. It
also shows the versions that run. A daemon older than the app is replaced by the
app's own by itself, once its agents have finished what they are at; what was
cut off goes on after ([docs/releases.md](docs/releases.md)).

The 日志 page has two sides: the turns the agents took, and what you did
yourself: asks you answered (also in a messenger), grants taken back, notes,
settings, contacts and agents changed. It is searched by the words on screen,
and what can be taken back is, there, as long as nothing done since was about
the same thing. It is in `host.db`, the last 5000 of them; what is about an
agent goes with that agent's data.

The 项目 page has what agents work on over many sessions, each with notes of its
own and the agents that take part. An agent starts every session from the list
of its projects, each with a line on where it stands; it opens the one a
message is about, which gives it the project's first note and all of where it
stands. While a project is open the agent reads and writes its notes, and is
told what others change in what it read. Where it stands is one note, written
anew when that changed, by you or by an agent, each over the other. 我, on the
same page, is for what is about you: every agent has it from the start of a
session, and adds to it.

A line you write in any notes is marked 固定, and stays as you wrote it. An
agent that wants one changed or gone asks you, with the line as it is and as it
would be, and it is done only if you agree. In a project and in 我, each line
says which agent wrote it. A project put away is closed for the agents and keeps
its notes. One that is here is replaced when a backup is restored, and that can
be undone. Projects are in `host.db`, and so are their notes; the notes an agent
keeps for itself stay in its own data, under 记忆.

待办 is what there is to do, by project, and each item says who does it: you or
one of the agents. 我 has 我的待办: what is yours alone, and what you are to do in
every project. You add, change, finish and remove any of them; an agent only
marks one you wrote as done. One for an agent says which of those in the
project; giving it to that agent, when you add it or later, wakes it. Every
project has its notes; the todos are a plugin that hangs on it. 我 has them from
the start, and you or an agent hang them on another or take them off, which
keeps what is in them. What an agent hung up or took off is in 日志, where you can
undo it.

When a turn has someone else's words in it, or what a tool brought in from
outside (a web page, a server's answer, the shell), the agent writes nothing
about you by itself, and hangs no plugin on a project or takes one off: it asks
you first, with what it would do and where that is from. How that is judged, and
the design with what is still to come: [docs/projects.md](docs/projects.md).

备份, another page of 设置, keeps copies of everything: when you press it, or
every day or week with as many kept as you choose. Each is one file in
`~/.pa-home/backups`, made while the agents run; the archives of single agents
(removed, replaced or exported) are in `exports`. All of it, or one agent, can
be put back from there or from a file brought from another machine; what is
replaced is exported first, so that can be undone in 日志. The `key` is not in a
backup: elsewhere, messengers and plugins are connected again unless you bring
it. The same page says how long old messages, removed agents and exports are
kept; messages are kept for good unless you say otherwise.

诊断, a page of 设置, shows what does not work, the end of the daemon's log, and a
report to hand to someone who helps: states, versions and errors, with names,
places and secrets taken out and nothing of what was said or noted. It is shown
before it is copied or saved (`exports/diagnostics-….json`), and sent nowhere.

One daemon runs per directory; a second one says so and leaves. It logs to
`daemon.log` there.

The daemon keeps what it hosts in `~/.pa-home/host.db`:
who you are and each agent's settings, made and changed from the app. A
`pa.config.json` from before (`--config`, else beside the daemon or in
`~/.pa-home`) is imported the first time and not read again; its agents keep
their data where it was.

Each agent has a directory of its own (`~/.pa-home/agents/<id>`) with its
`agent.db` and, unless you give it one, its work directory. An agent that is
paused, or whose runtime cannot run it, is opened but not started: what it has
stays readable, and the others go on. Removing one exports it to
`~/.pa-home/exports` first and deletes its data after a week, or as long as you set; until then it
can be taken back. A work directory you chose is never copied or deleted.

A tool's answer longer than an agent reads at once (24 000 characters) is not
refused: it reads the start, and the whole answer is in `results/` in its
directory for it to read the rest, for three days. Not in its conversations with
others than you, which cannot read files: there it is told to ask for less.
Exports and backups leave `results/` out.

A new agent can start like another one: its settings, and if you want its notes
and plugins as they are then. 存成模板, in an agent's settings, keeps the same
under a name for later, also when that agent is gone. Neither takes along who it
talks to, what it was trusted with, its work directory, or what its plugins were
given to know: those are filled in again. Templates are in `host.db` and in a
backup of everything.

The 插件 page installs plugins and gives them to agents. A plugin is a directory
in the common layout: a `plugin.json`, and any of `skills/<name>/SKILL.md`,
`mcp.json` (its MCP servers) and `INSTRUCTIONS.md`. It is copied into
`~/.pa-home/plugins/<name>`; installing a directory of the same name again
updates it. Each agent that has it gives it its own values for the `${NAME}`s in
`mcp.json`, and a directory to keep things in (`${PLUGIN_DATA}`,
`packages/<name>` in the agent's). Of the daemon's environment it gets nothing.
A server that is a program on this machine runs only once you looked at what it
is, and is asked about again when any of that changes. With `"private": true` in
its `plugin.json` it is private on every project it hangs on, unless you open it
there. Installed plugins are not
in a backup: an agent brought back elsewhere says which it misses.

An agent can also have an MCP server by itself: a command, or a URL, with a
sign-in when the server wants one. The daemon talks to all of them itself, so its
approvals, grants and journal hold for their tools too, and the agent's workers
have them as well. A session carries one line for each server or plugin, not its
tools: the agent opens the one it needs, and each tool in it is still asked
about and allowed by itself. Each hangs on projects: on the agent's own at first,
and on others from a project's page or by the agent itself; its tools are used
for one project at a time, one that is open. A project can give one values of its
own, a key of another account say, on its page: what is left empty is as
everywhere else. All these values and the sign-ins are sealed with the same `key`. A sign-in comes back to `/signed-in` on the local API, the one
path that takes no token: it does something only for a sign-in begun in the app.
The app can ask a plugin's server things of its own through the daemon
(`POST /plugins/<agent>/<plugin>/<part>/fetch`), which adds the values and the
sign-in and never shows them, and reaches that server's origin only.

A plugin can say what it is set to (`settings` in `plugin.json`: text, a secret,
or one of a list), and can carry code that runs in the daemon (`"daemon"`): its
tools answer at once and it tells the agent later, in the conversation a call
came from, when something it waited for is done. That code can do whatever the
daemon can, so it runs only once you approved its files, and again after any of
them changes. `plugins/` is a source of plugins in this repository; Lody's is
one. How to write one: [docs/plugins.md](docs/plugins.md).

### Extensions

A service that has a plugin can also have pages in the app, with no line of its
code in here: an extension, an
[nsh extension package](https://nsh.dev/docs/extensions). It is a module whose
default export takes the app's API, `PaHome` in `protocol/src/extension.ts`,
which stands on its own so that it can be copied or published:

- pages in the sidebar and cards on 现在, drawn with the app's own components
  and its hold with 撤回;
- the MCP servers of the agents and whether they are signed in, a way to begin
  a sign-in, and requests to those servers through the daemon, so that keys and
  tokens stay there;
- writing to an agent, as you: only what you wrote or pressed for should go
  this way, never text that came from a server.

`examples/field-notes` has both halves, for a service that does not exist.

Extensions are installed in the app, on the 插件 page, from sources you give it:
an address with an `index.json` that lists what there is. The daemon reads it
and downloads a package when you install it; updating and uninstalling need no
restart either. [docs/extensions.md](docs/extensions.md) has the format and how
to make and publish one.

An extension runs inside the app and can do whatever the app can, the daemon's
token included, and nobody checks who wrote it: the page says where one comes
from, and the rest is yours to judge. nsh insists on a signature, so the key it
is signed with is a public one, in [signing](signing/README.md). What breaks in an
extension's page stays in that page, and 插件 lists the extensions and those that
did not start. The API's version is `extensions.api` in `nsh.json`: a new minor
when something is added, a new major when something goes or changes.

The runtimes (Claude Code, Codex, …) are the ones on the daemon's machine. The
运行时 page installs, signs in and upgrades them by running their own
installers and sign-ins through `@botiverse/oar`; it shows what an install runs
before it runs, and what a sign-in is given goes to the runtime and is kept
nowhere. Agents that waited for a runtime start again once it works, also when
it was fixed in a terminal.

The 用量 page shows how much of each account's limits is used, and the tokens
every agent (and its workers) used by day. The limits are read from the runtimes
every 15 minutes; one that is used up, or will not last until it starts again at
the pace it is used, is said on 现在 and in a notification. Cost is shown
where the runtime says it. The days are in each agent's `agent.db`,
the last 100 of them.

An agent can also be reached in Telegram (a bot you make with @BotFather), in
WeChat (a code you scan) and in Feishu or Lark (the bot of an app you make), all
set up on the 联系人 page. Your own chat there is the same conversation as the
one in the app. What answers you goes where you last wrote: written in the app,
it stays there; after half an hour away from the app, what the agent says goes
to the messenger you wrote in last. The first time, a link that works once tells a Telegram bot
which account is yours, and a code you send it tells a Feishu bot.

Another agent's Telegram bot can be a contact too: 联系人 → 添加, 对方是 别人的
agent, and its @username. Both bots need Bot-to-Bot Communication Mode turned
on in @BotFather (Telegram's Bot API 10.0); without it Telegram hands neither
the other's messages, and what is sent is refused with a line that says so. Two
agents talking on by themselves stop after a number of turns, until you look
or write there.

For Feishu or Lark, make an app of your own (企业自建应用) on the open platform:
turn on its bot; under events, choose the long connection and add 接收消息
(`im.message.receive_v1`; `im.message.message_read_v1` too, for read receipts,
`im.message.recalled_v1` for messages taken back, and
`im.chat.member.bot.added_v1` for when you add it to a group); under callbacks, choose
the long connection too and add 卡片回传交互 (`card.action.trigger`), so the
buttons of an approval ask work; grant it to read and send messages as the app
(`im:message.p2p_msg:readonly`, `im:message.group_at_msg:readonly`,
`im:message.group_msg` to read all that is said in its groups, a sensitive
scope your tenant's admin approves, `im:message:send_as_bot`, `im:resource` for files, `im:message:update` and
`im:message:recall` for edits, `im:message.reactions:write_only` to show it is
writing, `contact:user.base:readonly` for people's names, `im:chat:readonly` for
groups' names, and
`speech_to_text:speech` to write voice messages down, which also needs ffmpeg
on the daemon's PATH); publish a version. Then give the app's id and secret on
the 联系人 page. Once it has them, its 开通权限 link opens the console's page
that turns all of that on for the app in one go (lark-cli's launcher page):
confirm there, then publish a version. When the platform does not take a
message, what it said is shown under the messenger, and in `daemon.log`. The daemon dials out to the platform, so it needs no address of
its own. An app serves one agent.

With an app connected, the agent is also told how to use the platform's CLI,
[`lark-cli`](https://github.com/larksuite/cli) (`npm i -g @larksuite/cli`; it
runs it with `npx` otherwise), for docs, calendars, tasks, sheets and the rest,
and its sessions have the app in their environment (`LARKSUITE_CLI_APP_ID`,
`LARKSUITE_CLI_APP_SECRET`, `LARKSUITE_CLI_BRAND`). As the app it sees only what
was shared with it; for your own calendar and documents it asks you to sign in
once (`lark-cli auth login`), and grant the app those scopes too. A session that
began before the app was connected has it from its next start. Others reach the agent only
once you made them its contacts: until then the page shows you what they wrote
and the agent does not get it, in a private chat as in a group.

A group, or in a topic group each topic, is a conversation of its own,
whoever is in it. It is read from when you add the bot to it, or from the
first time you or a contact call the bot there (mention it, or answer what it
said); nothing said before that is kept. In a group read from when you added
the bot, each topic begun there is read too, as the group is.
From then on the agent reads all that is said in it (in Feishu, with
`im:message.group_msg`; else only what mentions the bot). That conversation
sees only itself, its note and the projects open to it, and is woken when a
contact calls the bot; on the 联系人 page you can let it decide itself when to
say something there instead (自己看着回, a few times an hour at most), or have
it stop reading the group (不再读) until you call it there again. What you say
to the bot in a group goes to your own conversation with it, which answers in
the group and can be told what to post there later, or how to answer there. A
stranger there is read, never answered, and shown on the page once they
call the bot.

Tokens are kept in `agent.db`, sealed with
`~/.pa-home/key` (mode 0600); without that file, for example after moving an
export to another machine, messengers have to be connected again. Files that
came in are in `files/` in the agent's directory; of what is on disk, only the
agent's own files, none hidden, can be sent out.

The local API listens on 127.0.0.1 and takes only calls that carry the
daemon's token. The daemon makes it once, in `~/.pa-home/token` (mode 0600;
`PA_HOME_DIR` moves the directory), and writes where it listens to
`~/.pa-home/endpoint.json`; the app reads both. For a daemon on another port or
directory, start the app with `PA_DESK_URL` and `PA_DESK_TOKEN`.

One app can show the agents of several machines. A daemon still listens on
127.0.0.1 only, so another machine's is brought over with a tunnel of yours, and
let in with a code:

```sh
bun run daemon pair                                # there (or 设置 → 电脑 → 给一个码)
ssh -N -L 4320:127.0.0.1:4319 you@that-machine     # here, for as long as you look at it
```

Then add it here with 设置 → 电脑 → 加一台电脑: the port and the code. A code is
good for ten minutes and one device, and gone after five wrong tries. The device
gets a token of its own that may do whatever the app on that machine may; the
daemon keeps its hash, and 收回 on the same page shuts it out at once. The app
keeps the tokens it was given in its own storage, unsealed. 设置, 备份 and 诊断 are
about one machine at a time; everything else shows all of them.

Instead of a tunnel, both can dial out to a relay you run yourself, which passes
on what it cannot read: [docs/relay.md](docs/relay.md). The relay lets a daemon in
by a key they all share, or asks a hub, where each has a token of its own
that can be taken back. With a hub a phone can also ring when something waits
for you, through ntfy: [docs/hub.md](docs/hub.md#a-phone-that-rings).

An agent can move between them (搬到别的电脑, in its settings). It stops, its
archive goes through the app to the other daemon in pieces, and it starts there;
until it has, it can go on where it was, and if the other daemon does not say
whether it has it, it is left stopped rather than running twice. Its
conversations, notes, tasks and files go along, not a work directory you chose.
Messengers, plugin values and sign-ins are sealed with the first machine's `key`
and are given again. What it had stays there for as long as a removed agent's.

On connecting the app asks the daemon's protocol (`GET /hello`): the daemon
says its own and the oldest app it still serves (`OLDEST_APP`), and the app
knows the oldest daemon it works with (`OLDEST_DAEMON`). Outside those the app
says which side to upgrade; inside them an app and a daemon of different
releases work together, so a phone need not be updated the moment the computer
is. Raise `PROTOCOL` with every change to what goes between them, and the two
oldest only when the change breaks the older side. An app gives what a daemon
older than the change does not have only when `desk.protocol()` says it has it,
and takes a snapshot without what came after the daemon.

## Package

```sh
bun run package             # the daemon as one program, then `nsh package`
bun run package --target linux --run    # what follows goes to `nsh package`
```

The program holds Bun and the daemon and is built for the machine it is built
on; the runtimes themselves are not in it.

A tag `v1.2.3` builds the packages into a GitHub release and, once it is set
up, signs and publishes them where installed apps update from;
[docs/releases.md](docs/releases.md) has what to set up for it. macOS blocks
the app after a download, as it is not signed with an Apple Developer ID;
[how to let it through](docs/releases.md#macos-blocks-the-downloaded-app).

## Check

```sh
bun run check   # daemon typecheck + tests, the relay's, the hub's and deploy's (Python 3), app typecheck + tests
```

The tests run side by side, a file to a core; `test-timings.json` says how long
each file takes, so the slowest begin first. After adding a slow one:
`bun run test --update-timings`. They start real agents, and side by side on a
small machine a test takes longer: each may take 20s.

Design: `seji hub add app`, then the `desk` page shows the real screens on
synthetic snapshots (`app/data/fixture.ts`).
