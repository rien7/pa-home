// A daemon on a runtime that does what the test says: `turn` is one turn of an
// agent's, with the calls it makes of its tools.

import { type ScriptedTurn, scriptedRuntime } from "@botiverse/oar/testing";
import type { AgentPlugin } from "@rien7/agent/kit";
import type { CallOutcome } from "@rien7/agent/tools";
import { expect } from "bun:test";
import type { Command, CommandResult, ProjectView, Snapshot } from "../../protocol/src/index.ts";
import { type Backups, createBackups } from "../src/backups.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import type { Host, HostOptions } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { makePlace, type Place, until } from "./place.ts";

export type Call = (tool: string, input?: unknown) => Promise<{ ok: boolean; code?: string; text: string }>;

/** A daemon whose agents do in a turn what the test says. */
export interface Up {
  place: Place;
  host: Host;
  desk: Desk;
  backups: Backups;
  see(): Promise<Snapshot>;
  shows<T>(f: (s: Snapshot) => T | false | null | undefined, what: string): Promise<T>;
  send(c: Command): Promise<CommandResult>;
  project(name: string): Promise<ProjectView>;
  /** A new project; its id. */
  make(name: string, agents?: string[]): Promise<string>;
  /** One turn of the agent's: what it was given (the session's own context apart), and what `run` made of it. */
  turn<T = void>(run?: (call: Call, /** The runtime's side of it: tools of its own, and tasks. */ t: ScriptedTurn) => Promise<T>, agent?: string, /** Begins it. Absent: the owner says something. */ by?: () => Promise<unknown>, /** In which of its conversations held apart; absent: the owner's. */ apart?: string): Promise<{ system: string; input: string; did: T }>;
  /** The directories the workers of a task had a turn in, one for each turn. */
  worked(task: string): string[];
  /** In how many of all the agent's turns so far it was told this: the kit also begins some by itself. */
  told(text: string, agent?: string): number;
  /** The agent's context starts anew. */
  anew(agent?: string): Promise<void>;
  /** The runtime made its context shorter; the session is the same. */
  compacted(agent?: string): Promise<void>;
}
const ups: Up[] = [];

const said = (r: CallOutcome["result"]) => (r.ok ? { ok: true, text: r.text ?? JSON.stringify(r.value) } : { ok: false, code: r.error.code, text: r.error.message });

/** `more`: plugins of the test's own; `o`: the host's, as `key`. */
export async function up(place = makePlace(), more: AgentPlugin[] = [], o: Partial<HostOptions> = {}): Promise<Up> {
  if (!place.store.agents().length) {
    place.add({ id: "work", name: "Work" });
    place.add({ id: "life", name: "Life" });
  }
  const jobs = new Map<string, (given: { system: string; input: string }, call: Call, t: ScriptedTurn) => Promise<void>>();
  const inputs: [agent: string, input: string][] = [];
  const dirs: [conversation: string, cwd: string][] = [];
  const host = place.host({
    ...o,
    runtime: (_id, agent) => ({
      runtime: scriptedRuntime({
        id: "demo",
        turn: async (t) => {
          const { cwd, env } = t.options as { cwd: string; env?: { CONVERSATION?: string } };
          const conversation = env?.CONVERSATION ?? "";
          dirs.push([conversation, cwd]);
          const [, apart] = conversation.split("/run/");
          const id = apart === undefined ? agent()!.id : `${agent()!.id}/${apart}`;
          inputs.push([id, t.input]);
          const job = jobs.get(id);
          jobs.delete(id);
          await job?.({ system: JSON.stringify(t.options), input: t.input }, async (tool, input = {}) => said((await agent()!.kit.call(tool, input, apart === undefined ? {} : { run: apart })).result), t);
          t.say("ok");
        },
      }),
      extra: { plugins: more },
    }),
  });
  const backups = createBackups({ host });
  const desk = createDesk({ host, backups, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
  await host.idle();
  const kit = (id: string) => host.agents().find((a) => a.row.id === id)!.hosted!.kit;
  const u: Up = {
    place,
    host,
    desk,
    backups,
    see: () => desk.snapshot(),
    shows: (f, what) => until(async () => f(await desk.snapshot()), what, 3000),
    send: (c) => desk.command(c),
    project: async (name) => (await desk.snapshot()).projects.find((p) => p.name === name && p.kind === "project")!,
    async make(name, agents = ["work"]) {
      const r = await desk.command({ kind: "project_save", name, agents });
      expect(r).toMatchObject({ ok: true });
      return r.ok ? r.project! : "";
    },
    async turn(run, agent = "work", by, apart) {
      let out: { system: string; input: string; did: never } | null = null;
      let failed: unknown;
      jobs.set(apart === undefined ? agent : `${agent}/${apart}`, async (given, call, t) => {
        try {
          out = { ...given, did: (await run?.(call, t)) as never };
        } catch (e) {
          failed = e;
        }
      });
      if (by) await by();
      else await until(async () => (await desk.command({ kind: "text", agent, text: "go on" })).ok, "it takes a message");
      await until(() => out || failed, "a turn ran", 3000);
      if (failed) throw failed;
      await until(async () => (await desk.snapshot()).agents.find((a) => a.id === agent && (apart === undefined ? a.turn === null : !a.apart.some((x) => x.busy && apart === ("contact" in x ? `c:${x.contact}` : `g:${x.group}`)))), "the turn is over");
      return out!;
    },
    worked: (task) => dirs.filter(([c]) => c === `task:${task}`).map(([, cwd]) => cwd),
    told: (text, agent = "work") => inputs.filter(([id, input]) => id === agent && input.includes(text)).length,
    anew: async (agent = "work") => {
      const k = kit(agent);
      expect(await k.engine.recycle(k.conversation, "switch")).toMatchObject({ outcome: "done" });
    },
    compacted: async (agent = "work") => {
      const k = kit(agent);
      await k.engine.compacted(k.conversation);
    },
  };
  ups.push(u);
  return u;
}
export const down = async (u: Up) => {
  ups.splice(ups.indexOf(u), 1);
  await u.desk.close();
};

/** What a test file does after each test. */
export const allDown = async () => {
  for (const u of ups) await u.desk.close();
  for (const p of new Set(ups.map((u) => u.place))) p.gone();
  ups.length = 0;
};

export const write = (u: Up, project: string, text: string, key = "MEMORY.md") => u.send({ kind: "memory_edit", project, edits: [{ key, index: 0, was: null, text }] });
export const lines = async (u: Up, project: string) => (await u.desk.memory(project)).notes.flatMap((n) => n.lines.filter((l) => l.text.trim()).map((l) => `${n.key} ${l.text}`));

/** The one thing the owner is asked now. */
export const asked = (u: Up) => u.shows((s) => s.asks.find((a) => a.decision.state === "open"), "the owner is asked");
export const answer = async (u: Up, choice: string) => {
  const a = await asked(u);
  expect(await u.send({ kind: "answer", agent: a.agent, stream: a.stream, seq: a.seq, choice })).toEqual({ ok: true });
  return a;
};
