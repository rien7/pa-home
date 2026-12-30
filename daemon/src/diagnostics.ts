// What helps to find out why something does not work: the end of the daemon's
// log, and a report the owner can hand to someone else. The report is made of
// states and counts, never of what was said, read or noted; what free text is
// left in it (errors, log lines) has names, places and secrets taken out.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, release, userInfo } from "node:os";
import { join } from "node:path";
import type { DiagnosticsView, LogLine, Snapshot } from "../../protocol/src/index.ts";
import { logPath } from "./log.ts";
import { scrubText } from "./scrub.ts";

const LINE = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (.*)$/;

/** The last lines the daemon wrote, oldest first; a line that goes on (a stack) is one with its first. */
export function logTail(home: string, max = 200): LogLine[] {
  const path = logPath(home);
  const lines: LogLine[] = [];
  for (const p of [`${path}.1`, path]) {
    if (!existsSync(p)) continue;
    for (const raw of readFileSync(p, "utf8").split("\n")) {
      const m = LINE.exec(raw);
      if (m) {
        const agent = /^\[([\w-]+)\] /.exec(m[2]!);
        lines.push({ at: Date.parse(m[1]!), text: agent ? m[2]!.slice(agent[0].length) : m[2]!, ...(agent ? { agent: agent[1] } : {}) });
      } else if (raw.trim() && lines.length) lines.at(-1)!.text += `\n${raw}`;
    }
  }
  return lines.slice(-max);
}

const escaped = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Takes out of a text whatever says who the owner is, whom they know, or lets someone in. */
export function cleaner(s: Snapshot, more: { userHome?: string; user?: string } = {}): (text: string) => string {
  const userHome = more.userHome ?? homedir();
  const names = new Map<string, string>();
  const put = (name: string | undefined, as: string) => {
    // One letter would be found in every word.
    if (name && name.trim().length > 1 && !names.has(name)) names.set(name, as);
  };
  s.agents.forEach((a, i) => (put(a.id, `agent-${i + 1}`), put(a.name, `agent-${i + 1}`), put(a.host, "a-computer"), put(a.cwd, "a-directory")));
  s.removed.forEach((a) => (put(a.id, "removed-agent"), put(a.name, "removed-agent")));
  s.templates.forEach((t) => put(t.name, "a-template"));
  // The one about the owner and the agents' own have names put above and below.
  s.projects.forEach((p) => p.kind === "project" && (put(p.name, "a-project"), put(p.cwd, "a-directory")));
  s.devices.forEach((d) => put(d.name, "a-device"));
  put(s.owner.name, "the-owner");
  s.contacts.forEach((c, i) => put(c.name, `contact-${i + 1}`));
  s.strangers.forEach((c) => put(c.name, "a-stranger"));
  s.bridges.forEach((b) => (put(b.account?.username, "a-bot"), put(b.account?.name, "a-bot")));
  s.plugins.forEach((p, i) => (put(p.at, `address-${i + 1}`), put(p.name, `plugin-${i + 1}`), p.kind === "url" && put(URL.parse(p.at)?.host, `host-${i + 1}`)));
  s.packages.forEach((p, i) => {
    put(p.from, "a-directory");
    put(p.name, `package-${i + 1}`);
    for (const x of p.servers) if (x.kind === "url") put(URL.parse(x.at)?.host, `package-host-${i + 1}`);
  });
  put(more.user ?? userInfo().username, "user");
  // The longest first: a name may be part of another.
  const known = [...names].sort((a, b) => b[0].length - a[0].length).map(([name, as]) => [new RegExp(/^[\w-]+$/.test(name) ? `(?<![A-Za-z0-9])${escaped(name)}(?![A-Za-z0-9])` : escaped(name), "gi"), as] as const);
  return (text) => {
    let out = scrubText(text)
      // Keys with a number first (a Telegram bot's), and other long runs of letters and digits.
      .replace(/\b\d{6,}:[\w-]{20,}/g, "•••")
      .replace(/\b([a-z][a-z0-9+.-]*:\/\/)(?:[^\s/@]*@)?([^\s/?#"'<>)]+)([^\s"'<>)]*)/gi, (_, scheme: string, host: string, rest: string) => `${scheme}${host}${rest.length > 1 ? "/…" : rest}`)
      .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "someone@…")
      .replaceAll(userHome, "~");
    for (const [re, as] of known) out = out.replace(re, as);
    return out.replace(/(?<![\w-])(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{32,}(?![\w-])/g, "•••").replace(/(?<![\d.:-])\d{7,}(?![\d.:-])/g, "…");
  };
}

/** The report, as text to read before it goes anywhere. */
export function report(s: Snapshot, log: LogLine[], clean = cleaner(s)): string {
  const said = (t: string | undefined) => (t === undefined ? undefined : clean(t));
  const at = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString());
  const label = (id: string) => `agent-${s.agents.findIndex((a) => a.id === id) + 1}`;
  const body = {
    made: at(s.now),
    daemon: { ...s.host.versions, protocol: s.protocol, startedAt: at(s.host.startedAt), service: s.host.service },
    machine: { platform: process.platform, arch: process.arch, release: release(), bun: Bun.version },
    settings: { notify: s.settings.notify, quiet: s.settings.quiet, approvals: s.settings.approvals },
    runtimes: s.runtimes
      .filter((r) => r.install?.state !== "not_found" || r.job)
      .map((r) => ({
        id: r.id,
        install: r.install,
        auth: r.auth && { state: r.auth.state, detail: "detail" in r.auth ? said(r.auth.detail) : undefined },
        quota: r.quota && { at: at(r.quota.at), limited: r.quota.limited, problem: r.quota.problem, windows: r.quota.windows.map((w) => ({ label: w.label, used: w.used })) },
        job: r.job && { kind: r.job.kind, state: r.job.state, reason: r.job.reason, detail: said(r.job.detail) },
      })),
    agents: s.agents.map((a) => {
      const turns = s.turns.filter((t) => t.agent === a.id);
      return {
        agent: label(a.id),
        runtime: a.runtime,
        model: a.model,
        effort: a.effort,
        serviceTier: a.serviceTier,
        state: a.state,
        up: a.up,
        problem: a.problem && { kind: a.problem.kind, detail: said(a.problem.detail) },
        approvals: a.approvals,
        held: a.held.map((h) => h.by),
        turns: turns.length,
        failed: turns.filter((t) => t.abandoned || (t.outcome && !["completed", "aborted"].includes(t.outcome))).map((t) => ({ at: at(t.startedAt), reason: t.reason, outcome: t.outcome, abandoned: t.abandoned, ms: t.ms, steps: t.steps.length, failure: said(t.failure) })),
        openAsks: s.asks.filter((x) => x.agent === a.id && x.decision.state === "open").length,
        tasksUnderWay: s.tasks.filter((t) => t.agent === a.id && ["queued", "running", "waiting", "question"].includes(t.status)).length,
        messengers: s.bridges.filter((b) => b.agent === a.id && b.state !== "none").map((b) => ({ bridge: b.bridge, state: b.state, linked: b.linked, connection: b.connection && { state: b.connection.state, downSince: at(b.connection.downSince), failures: b.connection.failures, error: said(b.connection.error) }, unsent: b.unsent?.why })),
        plugins: s.plugins.flatMap((p, i) => (p.agent === a.id ? [{ plugin: `plugin-${i + 1}`, kind: p.kind, on: p.on, state: p.state, late: p.late, tools: p.tools, login: p.login, detail: said(p.detail) }] : [])),
        packages: s.uses.flatMap((u) =>
          u.agent === a.id
            ? [{ package: said(u.package), on: u.on, problem: u.problem, detail: said(u.detail), parts: s.parts.filter((p) => p.agent === a.id && p.plugin === u.package).map((p) => ({ kind: p.kind, state: p.state, reason: p.reason, tools: p.tools, login: p.login, detail: said(p.detail) })) }]
            : [],
        ),
      };
    }),
    log: log.map((l) => `${at(l.at)} ${l.agent ? `[${clean(l.agent)}] ` : ""}${clean(l.text)}`),
  };
  return JSON.stringify(body, null, 2);
}

export const diagnose = (s: Snapshot, home: string): DiagnosticsView => {
  // Lines from before the log was scrubbed as it is written are in it still.
  const log = home ? logTail(home).map((l) => ({ ...l, text: scrubText(l.text) })) : [];
  return { path: home ? logPath(home) : "", log, report: report(s, log) };
};

/** Writes the report for the owner alone (0600) and says where. */
export function saveReport(view: DiagnosticsView, home: string, now: number): string {
  const dir = join(home, "exports");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `diagnostics-${new Date(now).toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-")}.json`);
  writeFileSync(path, `${view.report}\n`, { mode: 0o600 });
  return path;
}
