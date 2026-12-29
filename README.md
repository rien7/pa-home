# pa-home

A desktop GUI for personal agents built on [`@rien7/agent`](https://www.npmjs.com/package/@rien7/agent).

```
protocol/  the wire types between daemon and app (pure, no IO)
daemon/    hosts the agents (kit + oar runtimes) and serves them on 127.0.0.1
app/       the nsh desktop app; also the Seji design project (app/design)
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
cd app && nsh run App.tsx    # the window; PA_DESK_URL overrides http://127.0.0.1:4319
```

For real agents, copy `pa.config.example.json` to `pa.config.json` and pick
oar runtime ids (`claude`, `codex`, …) that are installed and signed in, then
`bun run daemon`. Each agent keeps its data under `dataDir/<id>/agent.db`; an
agent whose runtime fails to start shows as not running, the others go on.

The local API has no token yet: it listens on 127.0.0.1 only.

## Check

```sh
bun run check   # daemon typecheck + tests, app typecheck + tests
```

Design: `seji hub add app`, then the `desk` page shows the real screens on
synthetic snapshots (`app/data/fixture.ts`).
