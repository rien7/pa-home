// A runtime whose model is a script, so the desktop runs with no model, login
// or network. Everything past the model is real: the kit runs the turns, the
// crew runs workers, asks are entries in the inbox, the journal keeps turns.
//
// The lead, on what the owner says:
//   有「?」或「？」  → asks the owner to choose (`ask_person`)
//   有「提醒」        → sets a reminder a minute out
//   以「记住」开头    → adds a line to its notes (MEMORY.md)
//   otherwise          → hands it to a worker as a task, and says so
// A worker writes a plan, does its steps (a few seconds each, one tool call
// per step), and reports done; the lead then tells the owner.

import type { Runtime } from "@botiverse/oar";
import { scriptedRuntime } from "@botiverse/oar/testing";
import type { InboxTool } from "@rien7/agent/inbox";
import { invoke } from "@rien7/agent/tools";
import type { HostedAgent } from "./agent.ts";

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

export function demoRuntime(agent: () => HostedAgent | null, stepMs = STEP_MS): Runtime {
  // What the lead has dealt with: the owner's messages by seq, tasks it reported.
  let handled = 0;
  const reported = new Set<string>();
  return scriptedRuntime({
    id: "demo",
    model: "demo-script",
    turn: async (t) => {
      const a = agent();
      if (!a) return t.say("not ready");
      const conversation = t.options.env?.CONVERSATION ?? "";
      if (conversation.startsWith("task:")) return worker(a, conversation.slice(5), t, stepMs);
      for (const done of (await a.crew.crew().list({ all: true })).filter((x) => x.status === "done" && !reported.has(x.id))) {
        reported.add(done.id);
        await a.kit.call("message_post", { text: `「${done.title}」做完了：${done.last ?? ""}` });
      }
      const fresh = (await a.inbox.history("chat", { limit: 30 })).filter((e) => e.kind === "message" && e.author.id === a.owner && e.seq > handled);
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
