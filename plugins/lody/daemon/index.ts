// Lody, for an agent of pa-home: hand work to a Lody session and go on; when
// the session is done, the agent is told where it handed it over. A session it
// handed nothing to can be watched the same way (`lody-watch`). The tools
// answer at once. What runs Lody is its CLI (`cli.ts`); what watches is
// `watch.ts`. The workspace is the owner's choice (`LODY_WORKSPACE`), and so
// are the computer used when none is named (`LODY_MACHINE`) and the agent on it
// (`LODY_AGENT`), and, when it is not found by itself, where Lody's CLI is
// (`LODY_CLI`).
//
// No tool has a field called `project`: pa-home hangs a plugin's tools on its
// projects with a parameter of that name, and the kit leaves out a tool whose
// input has one.

import type { Plugin, PluginApi, PluginCode, PluginTool, SettingOption, ToolOutcome, Where } from "../../../protocol/src/plugin.ts";
import { type Lody, lodyCli } from "./cli.ts";
import { linkOf, watcher, type Watcher } from "./watch.ts";

const MAX_READ = 12000;
const MAX_ENTRY = 4000;

type Turn = { userTurnId?: string; assistantTurnId?: string; state?: string; durationMs?: number };
type Session = { sessionId?: string; title?: string; state?: string; freshness?: string; latestTurn?: Turn; activeTurns?: Turn[] };
type Entry = { id?: string; role?: string; text?: string; timestamp?: string; completedAt?: string };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const done = (text: string, data?: unknown): ToolOutcome => ({ ok: true, text, ...(data === undefined ? {} : { data }) });
const failed = (error: string, retry?: boolean): ToolOutcome => ({ ok: false, error, ...(retry ? { retry } : {}) });

export interface Deps {
  lody?: Lody;
  /** Between tries of following (tests). */
  backoff?: number[];
}

export function makePlugin(deps: Deps = {}): Plugin {
  return (api: PluginApi): PluginCode => {
    /** The CLI the owner named, or the one found. */
    const cli = (values: Record<string, string>) => deps.lody ?? lodyCli(str(values.LODY_CLI) ? { bin: str(values.LODY_CLI)! } : {});
    const lody = cli(api.values);
    const workspace = str(api.values.LODY_WORKSPACE);
    const machine = str(api.values.LODY_MACHINE);
    const agentConfig = str(api.values.LODY_AGENT);
    const W = workspace ? ["--workspace", workspace] : [];
    const watch: Watcher | null = workspace
      ? watcher({ lody, workspace, store: api.store, tell: api.tell, log: api.log, signal: api.signal, ...(deps.backoff ? { backoff: deps.backoff } : {}) })
      : null;
    void watch?.ready.catch((e) => api.log(`what was watched was not read: ${(e as Error).message}`));

    /** A tool's run, with the workspace chosen and Lody's errors told as they are. */
    const using =
      (run: (input: Record<string, unknown>, where: Where, signal: AbortSignal, w: Watcher) => Promise<ToolOutcome>) =>
      async (input: Record<string, unknown>, call: { where: Where; signal: AbortSignal }): Promise<ToolOutcome> => {
        if (!watch) return failed("No Lody workspace is chosen for this agent: the owner chooses one in the plugin's settings.");
        try {
          return await run(input, call.where, call.signal, watch);
        } catch (e) {
          return failed(`Lody: ${(e as Error).message}`, true);
        }
      };

    const observe = async (session: string, signal: AbortSignal) =>
      ((await lody.json(["session", "observe", session, ...W, "--json"], { signal })).session ?? {}) as Session;

    const start: PluginTool = {
      name: "start",
      description:
        "Start a new Lody session (a coding agent on one of the owner's computers) with a task, and go on with other things: when the session is done you are told here, with its reply. Do not wait for it or check on it in a loop.",
      effect: "write",
      input: {
        type: "object",
        properties: {
          prompt: { type: "string", description: "The task, whole: the session knows nothing else of this conversation." },
          title: { type: "string", description: "A short title for the session." },
          machine: { type: "string", description: "The computer, by id or name; the owner's default when left out." },
          agent: { type: "string", description: "The agent configuration on that computer (such as Claude Code or Codex), by id or name. Needed when the computer has several and the owner chose none for it; Lody's error lists them." },
          local_project: { type: "string", description: "A local project on that computer, by id, name or root path." },
          repo: { type: "string", description: "A GitHub repository (owner/repo) to work in, instead of a local project." },
          worktree: { type: "boolean", description: "Work in a new git worktree of the local project." },
          role: { type: "string", description: "A Lody Agent Role by id or name; it chooses the computer and agent." },
        },
        required: ["prompt"],
        additionalProperties: false,
      },
      run: using(async (input, where, signal, w) => {
        const prompt = str(input.prompt);
        if (!prompt) return failed("prompt is empty");
        const title = str(input.title);
        const on = str(input.machine) ?? machine;
        // The owner's agent is of the owner's computer.
        const agent = str(input.agent) ?? (str(input.machine) ? undefined : agentConfig);
        const args = ["session", "create", ...W, "--standalone", "--json", "--prompt-file", "-"];
        if (title) args.push("--title", title);
        if (str(input.role)) args.push("--agent-role", str(input.role)!);
        else {
          if (on) args.push("--machine", on);
          if (agent) args.push("--agent-config", agent);
        }
        if (str(input.local_project)) args.push("--local-project", str(input.local_project)!);
        if (str(input.repo)) args.push("--repo", str(input.repo)!);
        if (input.worktree === true) args.push("--worktree");
        const r = await lody.json(args, { input: prompt, signal });
        const session = str(r.sessionId);
        const turn = str(r.userTurnId);
        if (!session || !turn) return failed("Lody did not say which session it started");
        await w.add({ where, session, turn, at: Date.now(), ...(title ? { title } : {}) });
        return done(`Started Lody session ${session}: ${linkOf(workspace!, session)}. You are told here when it is done; go on meanwhile.`, { session, turn });
      }),
    };

    const send: PluginTool = {
      name: "send",
      description:
        "Send a message to a Lody session: it is queued after what the session is doing, or, with steer, given to it now. You are told here when the session has answered it.",
      effect: "write",
      input: {
        type: "object",
        properties: {
          session: { type: "string", description: "The session's id." },
          prompt: { type: "string", description: "The message." },
          steer: { type: "boolean", description: "Give it to the turn that runs now instead of queueing it; that turn's reply ends where it was." },
        },
        required: ["session", "prompt"],
        additionalProperties: false,
      },
      run: using(async (input, where, signal, w) => {
        const session = str(input.session);
        const prompt = str(input.prompt);
        if (!session || !prompt) return failed("session and prompt are needed");
        const steer = input.steer === true;
        const running = steer ? (await observe(session, signal)).activeTurns?.find((t) => t.state === "running")?.userTurnId : undefined;
        const r = await lody.json(["session", "chat", session, ...W, "--json", "--prompt-file", "-", ...(steer ? ["--steer"] : [])], { input: prompt, signal });
        const turn = str(r.userTurnId);
        if (!turn) return failed("Lody did not say what it made of the message");
        if (r.delivery === "steered" && running) await w.steered(session, running, turn);
        await w.add({ where, session, turn, at: Date.now() });
        const how = r.delivery === "queued" ? "It is queued after what the session is doing." : r.delivery === "steered" ? "It was given to the turn that ran." : "";
        return done([`Sent to Lody session ${session}.`, how, "You are told here when it has answered."].filter(Boolean).join(" "), { session, turn, delivery: r.delivery ?? null });
      }),
    };

    const status: PluginTool = {
      name: "status",
      description: "How a Lody session is now: idle, running, waiting for a permission, and its latest turn. You are told when what you handed over is done; use this only when asked.",
      effect: "read",
      input: { type: "object", properties: { session: { type: "string", description: "The session's id." } }, required: ["session"], additionalProperties: false },
      run: using(async (input, _where, signal, w) => {
        const session = str(input.session);
        if (!session) return failed("session is needed");
        const s = await observe(session, signal);
        const lt = s.latestTurn;
        const lines = [
          `Lody session ${session}${s.title ? ` "${s.title}"` : ""}: ${s.state ?? "unknown"}${s.freshness === "unavailable" ? " (Lody cannot read it now)" : ""}.`,
          lt ? `Latest turn ${lt.userTurnId}: ${lt.state ?? "unknown"}.` : "No turn yet.",
          s.state === "waiting" ? "It waits for someone to allow what it asked, in Lody; nobody can answer that from here." : "",
          w.jobs().some((j) => j.session === session) ? "You are told here when what you handed it is done." : "",
          linkOf(workspace!, session),
        ];
        return done(lines.filter(Boolean).join("\n"), s);
      }),
    };

    const read: PluginTool = {
      name: "read",
      description: "Read the latest messages of a Lody session: what was asked and what it replied.",
      effect: "read",
      input: {
        type: "object",
        properties: {
          session: { type: "string", description: "The session's id." },
          limit: { type: "integer", minimum: 1, maximum: 50, description: "How many messages, the latest; 6 when left out." },
        },
        required: ["session"],
        additionalProperties: false,
      },
      run: using(async (input, _where, signal) => {
        const session = str(input.session);
        if (!session) return failed("session is needed");
        const limit = typeof input.limit === "number" ? Math.max(1, Math.min(50, Math.floor(input.limit))) : 6;
        const h = await lody.json(["session", "history", session, ...W, "--limit", String(limit), "--json"], { signal });
        const entries = (h.entries ?? []) as Entry[];
        if (!entries.length) return done(`Lody session ${session} has no messages yet.`);
        let left = MAX_READ;
        const parts: string[] = [];
        for (const e of [...entries].reverse()) {
          const text = (e.text ?? "").length > MAX_ENTRY ? `${e.text!.slice(0, MAX_ENTRY)}\n… (cut)` : (e.text ?? "");
          const who = e.role === "assistant" ? `reply${e.completedAt ? "" : " (not finished)"}` : (e.role ?? "entry");
          const part = `[${who}, ${e.timestamp ?? "?"}]\n${text}`;
          if (part.length > left) break;
          left -= part.length;
          parts.unshift(part);
        }
        return done(parts.join("\n\n"));
      }),
    };

    const cancel: PluginTool = {
      name: "cancel",
      description: "Cancel the turn a Lody session is running now. What was queued after it goes on.",
      effect: "write",
      input: { type: "object", properties: { session: { type: "string", description: "The session's id." } }, required: ["session"], additionalProperties: false },
      run: using(async (input, _where, signal, w) => {
        const session = str(input.session);
        if (!session) return failed("session is needed");
        const t = (await observe(session, signal)).activeTurns?.find((x) => x.state === "running" || x.state === "pending");
        if (!t?.userTurnId) return done(`Lody session ${session} runs nothing now.`);
        await lody.json(["session", "cancel", session, ...W, "--turn-id", t.assistantTurnId ?? `assistant:${t.userTurnId}`, "--json"], { signal });
        const ours = w.jobs().some((j) => j.session === session && j.turn === t.userTurnId);
        return done(`Asked Lody session ${session} to cancel turn ${t.userTurnId}.${ours ? " You are told here once it has." : ""}`);
      }),
    };

    const watchTool: PluginTool = {
      name: "watch",
      description:
        "Be told here when a Lody session you did not hand anything to finishes a turn, with its reply: the one it runs now, or else the next one it starts. With every, each turn it runs from now on, until lody-unwatch. Do not check on it in a loop.",
      effect: "read",
      input: {
        type: "object",
        properties: {
          session: { type: "string", description: "The session's id." },
          every: { type: "boolean", description: "Each turn from now on, not only the next one." },
        },
        required: ["session"],
        additionalProperties: false,
      },
      run: using(async (input, where, signal, w) => {
        const session = str(input.session);
        if (!session) return failed("session is needed");
        const s = await observe(session, signal);
        const every = input.every === true;
        const title = str(s.title);
        const r = await w.watch({ where, session, every, ...(title ? { title } : {}) }, { ...s, sessionId: session });
        const name = `Lody session ${session}${title ? ` "${title}"` : ""}`;
        const now = r.turns.length ? `It runs turn ${r.turns.join(", ")} now: you are told here when that is done.` : "";
        const then = every ? "You are told here of each turn it runs from now on, until lody-unwatch." : r.kept ? "It runs nothing now: you are told here when the next turn it starts is done." : "";
        return done([`Watching ${name}.`, now, then, s.state === "waiting" ? "It waits for someone to allow what it asked, in Lody; nobody can answer that from here." : "", linkOf(workspace!, session)].filter(Boolean).join("\n"), { session, turns: r.turns, every, kept: r.kept });
      }),
    };

    const unwatch: PluginTool = {
      name: "unwatch",
      description: "Stop being told of a Lody session you watch (lody-watch). What you handed to it yourself is still told.",
      effect: "read",
      input: { type: "object", properties: { session: { type: "string", description: "The session's id." } }, required: ["session"], additionalProperties: false },
      run: using(async (input, _where, _signal, w) => {
        const session = str(input.session);
        if (!session) return failed("session is needed");
        const r = await w.unwatch(session);
        if (!r.watched && !r.turns) return done(`Lody session ${session} was not watched.`);
        const ours = w.jobs().some((j) => j.session === session);
        return done(`Lody session ${session} is not watched any more.${ours ? " What you handed to it yourself is still told here." : ""}`, r);
      }),
    };

    const list: PluginTool = {
      name: "list",
      description: "What you handed to Lody that is not done yet, and the Lody sessions you watch.",
      effect: "read",
      input: { type: "object", properties: {}, additionalProperties: false },
      run: using(async (_input, _where, _signal, w) => {
        await w.ready;
        const jobs = w.jobs();
        const watches = w.watches();
        if (!jobs.length && !watches.length) return done("Nothing handed to Lody waits, and no Lody session is watched.");
        const lines = [
          ...jobs.map((j) => `- ${j.title ? `"${j.title}" ` : ""}session ${j.session}, turn ${j.turn}, since ${new Date(j.at).toISOString()}${j.watched ? ", watched" : ""}${j.waiting ? ", waiting for a permission" : ""}`),
          ...watches.map((x) => `- watching ${x.title ? `"${x.title}" ` : ""}session ${x.session}: ${x.every ? "each turn" : "the next turn"}, since ${new Date(x.at).toISOString()}`),
        ];
        return done(lines.join("\n"), {
          jobs: jobs.map(({ session, turn, at, title, watched }) => ({ session, turn, at, title, watched: watched === true })),
          watches: watches.map(({ session, at, title, every }) => ({ session, at, title, every: every === true })),
        });
      }),
    };

    return {
      tools: [start, send, status, read, cancel, list, watchTool, unwatch],
      async options(setting, values, signal): Promise<SettingOption[]> {
        // As the form has it now, though not kept yet.
        const lody = cli(values);
        if (setting === "LODY_WORKSPACE") {
          const r = await lody.json(["workspace", "list", "--json"], { signal });
          type Space = { id?: string; name?: string; slug?: string; isDefault?: boolean };
          return ((r.workspaces ?? []) as Space[])
            .filter((s) => typeof s.id === "string")
            .map((s) => ({ value: s.id!, label: s.name || s.slug || s.id!, ...(s.isDefault || s.id === r.defaultWorkspaceId ? { default: true as const } : {}) }));
        }
        if (setting === "LODY_AGENT") {
          const w = str(values.LODY_WORKSPACE);
          if (!w) throw new Error("Choose LODY_WORKSPACE first.");
          const m = str(values.LODY_MACHINE);
          if (!m) throw new Error("Choose LODY_MACHINE first: each computer has its own.");
          const r = await lody.json(["agent-config", "list", "--workspace", w, "--machine", m, "--json", "--all-pages"], { signal });
          type Config = { id?: string; name?: string };
          return ((r.items ?? []) as Config[]).filter((c) => typeof c.id === "string").map((c) => ({ value: c.id!, label: c.name || c.id! }));
        }
        if (setting === "LODY_MACHINE") {
          const w = str(values.LODY_WORKSPACE);
          if (!w) throw new Error("Choose LODY_WORKSPACE first.");
          const r = await lody.json(["machine", "list", "--workspace", w, "--json", "--all-pages"], { signal });
          type Machine = { id?: string; name?: string; onlineStatus?: string; canUse?: boolean };
          return ((r.items ?? []) as Machine[])
            .filter((m) => typeof m.id === "string" && m.canUse !== false)
            .map((m) => ({ value: m.id!, label: `${m.name || m.id}${m.onlineStatus === "offline" ? " (offline)" : ""}` }));
        }
        return [];
      },
    };
  };
}

export default makePlugin();
