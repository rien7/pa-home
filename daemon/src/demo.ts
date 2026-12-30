// A runtime whose model is a script, so the desktop runs with no model, login
// or network. Everything past the model is real: the kit runs the turns, the
// crew runs workers, asks are entries in the inbox, the journal keeps turns.
//
// The lead, on what the owner says:
//   有「?」或「？」  → asks the owner to choose (`ask_person`)
//   有「提醒」        → sets a reminder a minute out
//   以「记住」开头    → adds a line to its notes (MEMORY.md)
//   以「发」开头      → posts a notice (`post_notice`), which is held for the
//                       owner's answer and runs on it; "always" grants it
//   otherwise          → hands it to a worker as a task, and says so
// To someone else, in the conversation with them: asks the owner about a
// question (`ask_owner`), and says a word to anything else.
// A worker writes a plan, does its steps (a few seconds each, one tool call
// per step), and reports done; the lead then tells the owner.

import { join } from "node:path";
import type { Runtime } from "@botiverse/oar";
import { scriptedRuntime } from "@botiverse/oar/testing";
import type { InboxTool } from "@rien7/agent/inbox";
import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import { defineTool, holdWhen, invoke, ok, s, type ToolPolicy } from "@rien7/agent/tools";
import type { HostedAgent } from "./agent.ts";
import { newest } from "./snapshot.ts";
import type { Store } from "./store.ts";

const STEP_MS = 2500;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new Error("aborted"));
    });
  });

const steps = (title: string) => [
  { step: `找齐「${title}」要用的材料`, tool: "search_files" },
  { step: "逐份读完，记下要点", tool: "read_file" },
  { step: "整理成一页", tool: "write_note" },
];

/** What the demo agent may do only with the owner's say: post a notice. */
export function demoTools(): { plugins: AgentPlugin[]; policies: ToolPolicy<TurnScope>[] } {
  const posted: string[] = [];
  const notice = defineTool({
    name: "post_notice",
    title: "发通知",
    description: "Post a notice to the team.",
    input: s.object({ text: s.string() }),
    effect: "write",
    run: async ({ text }) => {
      posted.push(text);
      return ok({ text }, `posted: ${text}`);
    },
  });
  return {
    plugins: [{ name: "demo", setup: () => ({ tools: [notice as never] }) }],
    policies: [holdWhen({ match: (t) => t.name === "post_notice", reason: "会以你的名义发出去", apply: "on_answer" })],
  };
}

export function demoRuntime(agent: () => HostedAgent | null, stepMs = STEP_MS): Runtime {
  // What the lead has dealt with: the owner's messages by seq, tasks it reported.
  let handled = 0;
  const reported = new Set<string>();
  /** The same of its conversations with others, by stream. */
  const answered = new Map<string, number>();
  return scriptedRuntime({
    id: "demo",
    model: "demo-script",
    turn: async (t) => {
      const a = agent();
      if (!a) return t.say("not ready");
      const conversation = t.options.env?.CONVERSATION ?? "";
      if (conversation.startsWith("task:")) return worker(a, conversation.slice(5), t, stepMs);
      const [, run] = conversation.split("/run/");
      if (run !== undefined) {
        const at = a.kit.activity().runs?.find((r) => r.run === run)?.activity?.turn?.focus[0];
        const last = at === undefined ? undefined : (await newest(a.inbox, at, 30)).filter((e) => e.kind === "message" && e.author.id !== a.id).at(-1);
        if (at !== undefined && last && last.seq > (answered.get(at) ?? 0)) {
          answered.set(at, last.seq);
          const asks = /[?？]/.test(last.text);
          if (asks) await a.kit.call("ask_owner", { question: `${last.author.name ?? "对方"}问：${last.text.trim()}` }, { run });
          await a.kit.call("message_post", { target: at, text: asks ? "我问问，回头告诉你" : "好" }, { run });
        }
        return t.say("ok");
      }
      for (const done of (await a.crew.crew().list({ all: true })).filter((x) => x.status === "done" && !reported.has(x.id))) {
        reported.add(done.id);
        await a.kit.call("message_post", { text: `「${done.title}」做完了：${done.last ?? ""}` });
      }
      const fresh = (await newest(a.inbox, "chat", 30)).filter((e) => e.kind === "message" && e.author.id === a.owner && e.seq > handled);
      // An answer to an ask is the ask's business, not a new request.
      for (const m of fresh.filter((e) => e.replyTo !== undefined)) handled = Math.max(handled, m.seq);
      for (const m of fresh.filter((e) => e.replyTo === undefined)) {
        handled = Math.max(handled, m.seq);
        const said = m.text.trim();
        if (/[?？]/.test(said)) await a.kit.call("ask_person", { question: said, options: ["好", "再等等"], recommended: "好", text: true });
        else if (said.startsWith("记住")) {
          const key = a.memory.space().policy.layout.entry;
          const { snapshot, docs } = await a.memory.space().load();
          const was = snapshot.get(key) ?? "# 记住的事\n";
          const line = `- ${said.replace(/^记住[：:，,\s]*/, "")}`;
          await a.kit.call("memory_write", { key, content: `${was.replace(/\n*$/, "\n")}${line}\n`, version: docs.get(key)?.version ?? 0 });
          await a.kit.call("message_post", { text: "记下了" });
        } else if (said.startsWith("发")) {
          const text = said.slice(1).replace(/^[：:\s]*/, "");
          const r = await a.kit.call("post_notice", { text });
          // Held: the owner was asked, and the call runs on the answer.
          if (r.result.ok) await a.kit.call("message_post", { text: `发出去了：${text}` });
        } else if (said.includes("提醒")) {
          await a.kit.call("remind", { at: new Date(Date.now() + 60_000).toISOString(), text: said.replace(/提醒我?/, "").trim() || "该看看了" });
          await a.kit.call("message_post", { text: "好，一分钟后提醒你" });
        } else if (said) {
          await a.kit.call("task_start", { title: said.slice(0, 24), brief: said });
          await a.kit.call("message_post", { text: "好，交给一个 worker 去做，做完告诉你" });
        }
      }
      t.say("ok");
    },
  });
}

async function worker(a: HostedAgent, id: string, t: Parameters<Parameters<typeof scriptedRuntime>[0]["turn"]>[0], stepMs: number) {
  const task = await a.crew.crew().get(id);
  if (!task) return t.say("no task");
  const plan = steps(task.title);
  const write = (done: number) =>
    t.tool("update_plan", JSON.stringify({ plan: plan.map((p, i) => ({ step: p.step, status: i < done ? "completed" : i === done ? "in_progress" : "pending" })) }));
  const report = (status: "progress" | "done", text: string) =>
    invoke(a.crew.crew().workerTools()[0] as InboxTool, { status, text }, { scope: { reader: task.worker, stream: id } });
  for (const [i, p] of plan.entries()) {
    await write(i);
    await t.tool(p.tool, JSON.stringify({ about: task.title }), () => sleep(stepMs, t.signal));
    if (i === 0) await report("progress", "材料找齐了，在读");
  }
  await write(plan.length);
  await report("done", `整理好了「${task.title}」，要点三条`);
  t.say("done");
}

/** The demo's two agents. */
export function seedDemo(store: Store, home: string): void {
  store.setOwner({ id: "owner", name: "我" });
  const at = Date.now();
  for (const [i, a] of ([{ id: "work", name: "工作 PA", tone: "blue" }, { id: "life", name: "生活 PA", tone: "green" }] as const).entries())
    store.add({ ...a, host: "", runtime: "demo", dir: join(home, "agents", a.id), paused: false, createdAt: at + i });
}
