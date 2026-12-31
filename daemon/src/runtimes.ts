// The runtimes on this machine: what is installed, signed in and newer, and
// the owner's say over them — install, sign in and out, upgrade — each run by
// the runtime's own program through oar. One thing at a time per runtime.
// What a sign-in is given goes to the runtime and nowhere else.

import type { AccountUsageSnapshot, AvailableInstallation, ExecutableInstallation, InstallationSnapshot, ModelEntry, Runtime, VersionUnsupportedInstallation } from "@botiverse/oar";
import type { AgentProblem, InstallPlanView, ModelOption, ModelsView, QuotaView, RuntimeAuth, RuntimeInstall, RuntimeJob, RuntimeView } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";

type ModelOptionDetail = NonNullable<ModelEntry["effortDetails"]>[number];

export type RuntimeCheck = { ok: true; installation: AvailableInstallation } | { ok: false; problem: AgentProblem };

const PROBE_MS = 15_000;
const QUOTA_MS = 40_000;

const no = (kind: AgentProblem["kind"], detail?: string): RuntimeCheck => ({ ok: false, problem: { kind, ...(detail ? { detail } : {}) } });

/** One without a probe is compiled in. */
const probe = async (r: Runtime): Promise<InstallationSnapshot> => (r.installation ? await r.installation({ timeoutMs: PROBE_MS }) : { kind: "available", via: "bundled" });

/** Whether it is signed in. One that cannot say is asked for its models: with no account or key it has none to give. */
async function authOf(r: Runtime, found: AvailableInstallation): Promise<RuntimeAuth | null> {
  if (r.authStatus) {
    const a = await r.authStatus(found, { timeoutMs: PROBE_MS }).catch((x) => ({ kind: "unknown" as const, detail: message(x) }));
    if (a.kind !== "logged_in") return { state: a.kind, ...(a.detail ? { detail: a.detail } : {}) };
    const { email, plan, method, expiresAt } = a.account ?? {};
    return { state: "logged_in", ...(email ? { email } : {}), ...(plan ? { plan } : {}), ...(method ? { method } : {}), ...(expiresAt ? { expiresAt: new Date(expiresAt as never).getTime() } : {}) };
  }
  if (!r.listModels) return null;
  const got = await r.listModels(found, { timeoutMs: PROBE_MS }).catch((x) => ({ kind: "unsupported" as const, reason: message(x) }));
  if (got.kind === "ok") return null;
  return got.kind === "unauthenticated" ? { state: "logged_out", ...(got.detail ? { detail: got.detail } : {}) } : { state: "unknown", detail: tail(got.reason) };
}

/** Whether a runtime can run an agent now: installed, usable, signed in. */
export async function checkRuntime(id: string, runtime: Runtime | undefined): Promise<RuntimeCheck> {
  if (!runtime) return no("runtime_missing", `no runtime called ${id}`);
  const found = await probe(runtime);
  if (found.kind === "not_found") return no("runtime_missing");
  if (found.kind === "unsupported") return no("runtime_unsupported", found.reason);
  // Only a plain "signed out" stops it: what the runtime cannot tell, its first turn will.
  const auth = await authOf(runtime, found);
  if (auth?.state === "logged_out") return no("not_logged_in", auth.detail);
  return { ok: true, installation: found };
}

/** What a failed turn says about its runtime (oar's failure class); null: nothing that lasts. */
export function turnProblem(failure: string | undefined): AgentProblem["kind"] | null {
  if (failure === "auth") return "not_logged_in";
  if (failure === "quota" || failure === "billing") return "quota";
  if (failure === "refused") return "runtime_refused";
  return null;
}

export interface Runtimes {
  views(): RuntimeView[];
  on(listener: () => void): () => void;
  /** Looks at one, or all; with `updates`, asks what is newer too (that goes over the network). */
  check(id?: string, o?: { updates?: boolean }): Promise<void>;
  /** Asks the accounts of these how much of their limits is used, where they can say. Those not named are forgotten. */
  readQuota(ids: readonly string[]): Promise<void>;
  install(id: string, line?: string): void;
  login(id: string): void;
  logout(id: string): void;
  upgrade(id: string): void;
  reply(id: string, ask: number, text: string): void;
  cancel(id: string): void;
  plan(id: string, line?: string): Promise<InstallPlanView>;
  models(id: string, cwd?: string): Promise<ModelsView>;
  close(): void;
}

export interface RuntimesOptions {
  list: readonly Runtime[];
  now?: () => number;
  /** A runtime was made usable (installed, signed in, upgraded): agents that waited for it can try again. */
  onFixed?: (id: string) => void;
  /** Its default model list is asked again after this. Default a minute. */
  modelsMs?: number;
}

interface Entry {
  runtime: Runtime;
  found: InstallationSnapshot | null;
  auth?: RuntimeAuth;
  update?: RuntimeView["update"];
  job?: RuntimeJob;
  stop?: AbortController;
  answer?: (text: string) => void;
  quota?: QuotaView;
  reading?: Promise<void>;
  models: Map<string, { at: number; got: Promise<ModelsView> }>;
}

/** The last lines a program printed, without colours. */
const tail = (output: string, max = 400): string => {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal colours
  const lines = output.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
  const out = lines.slice(-4).join("\n");
  return out.length > max ? `…${out.slice(-max)}` : out;
};

/** The copy an updater can take: a program on this machine, also one too old to run. */
function upgradable(f: InstallationSnapshot | null): ExecutableInstallation | VersionUnsupportedInstallation | null {
  if (f?.kind === "available" && f.via === "executable") return f;
  return f?.kind === "unsupported" && f.code === "version_unsupported" ? f : null;
}

/** What an account said of its limits; what it did not say now stays as it was. */
export function quotaView(got: AccountUsageSnapshot | null, at: number, was?: QuotaView): QuotaView {
  if (got?.kind !== "available") return { ...(was ?? { at, limited: false, windows: [] }), problem: got === null ? "failed" : got.kind === "unsupported" ? "unsupported" : "signed_out" };
  const when = (t: string | undefined) => (t ? Date.parse(t) : undefined);
  return {
    at,
    limited: got.rateLimited,
    windows: got.windows.map((w) => {
      const resetsAt = when(w.resetsAt);
      return { ...(w.id ? { id: w.id } : {}), label: w.label, used: w.usedRatio, ...(resetsAt ? { resetsAt } : {}), ...(w.durationMs ? { ms: w.durationMs } : {}), ...(w.scope && w.scope.kind !== "account" ? { of: w.scope.name } : {}) };
    }),
    ...(got.credits ? { credits: { available: got.credits.available, ...(got.credits.unlimited ? { unlimited: true } : {}), ...(got.credits.balance ? { balance: got.credits.balance } : {}) } } : {}),
  };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A model's levels or tiers with the runtime's names for them; undefined: none. `default` opts out of a tier, it is none. */
export function optionsOf(ids: readonly string[] | undefined, details: readonly ModelOptionDetail[] | undefined): ModelOption[] | undefined {
  const list = (ids ?? []).filter((id) => id && id !== "default").map((id) => {
    const name = details?.find((d) => d.id === id)?.displayName;
    return { id, ...(name ? { name } : {}) };
  });
  return list.length ? list : undefined;
}

function installOf(f: InstallationSnapshot): RuntimeInstall {
  if (f.kind === "not_found") return { state: "not_found" };
  if (f.kind === "available") return f.via === "bundled" ? { state: "available", bundled: true } : { state: "available", ...(f.version ? { version: versionOf(f.version) } : {}) };
  return { state: "unsupported", reason: f.reason, ...("installedVersion" in f && f.installedVersion ? { installed: versionOf(f.installedVersion) } : {}), ...("requiredVersion" in f && f.requiredVersion ? { required: f.requiredVersion } : {}) };
}

/** `2.1.296 (Claude Code)`, `codex-cli 0.162.1` → the number. */
export const versionOf = (said: string): string => /\d+(?:\.\d+)+[\w.+-]*/.exec(said)?.[0] ?? said;

export function createRuntimes(o: RuntimesOptions): Runtimes {
  const now = o.now ?? Date.now;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const l of listeners) l();
  };
  const entries = new Map<string, Entry>(o.list.map((runtime) => [runtime.id, { runtime, found: null, models: new Map() }]));
  let closed = false;
  let asks = 0;

  const entry = (id: string): Entry => {
    const e = entries.get(id);
    if (!e) throw new Refused("not_found", `no runtime ${id}`);
    return e;
  };

  const look = async (e: Entry, updates: boolean) => {
    const { runtime: r } = e;
    const found = await probe(r).catch((x): InstallationSnapshot => ({ kind: "unsupported", code: "readiness_failed", via: "executable", command: r.id, reason: message(x) }));
    const auth = found.kind === "available" ? await authOf(r, found) : null;
    e.found = found;
    if (auth) e.auth = auth;
    else delete e.auth;
    changed();
    const updatable = upgradable(found);
    if (updates && r.checkUpdate && updatable) {
      const u = await r.checkUpdate(updatable).catch(() => null);
      // Named also for a copy its updater cannot reach: the owner can still know.
      if (u?.installed && u.latest && versionOf(u.installed) !== versionOf(u.latest) && (u.kind !== "ok" || u.updateAvailable)) e.update = { installed: versionOf(u.installed), latest: versionOf(u.latest) };
      else delete e.update;
      changed();
    }
  };

  /** Runs one thing on a runtime, then looks at it again. */
  const work = (id: string, kind: RuntimeJob["kind"], run: (e: Entry, job: RuntimeJob, tell: () => void) => Promise<Partial<RuntimeJob>>) => {
    const e = entry(id);
    if (e.job?.state === "running") throw new Refused("busy", `${id}: ${e.job.kind} is running`);
    const job: RuntimeJob = { kind, state: "running", startedAt: now() };
    e.job = job;
    changed();
    void (async () => {
      let end: Partial<RuntimeJob>;
      try {
        end = await run(e, job, changed);
      } catch (x) {
        end = { state: "failed", reason: "error", detail: tail(message(x)) };
      }
      delete e.stop;
      delete e.answer;
      e.models.clear();
      // It may be another account now.
      if (kind === "login" || kind === "logout") delete e.quota;
      await look(e, kind === "upgrade").catch(() => undefined);
      e.job = { kind, state: "done", startedAt: job.startedAt, ...end, endedAt: now() };
      changed();
      if (!closed && e.job.state === "done" && kind !== "logout") o.onFixed?.(id);
    })();
  };

  const available = (e: Entry): AvailableInstallation => {
    if (e.found?.kind !== "available") throw new Refused("unsupported", `${e.runtime.id} is not installed`);
    return e.found;
  };
  const failed = (reason: string, detail?: string): Partial<RuntimeJob> => ({ state: "failed", reason, ...(detail ? { detail } : {}) });

  return {
    views: () =>
      [...entries.values()].map((e): RuntimeView => {
        const { runtime: r, found } = e;
        const here = found?.kind === "available";
        return {
          id: r.id,
          name: r.brand.name,
          install: found ? installOf(found) : null,
          ...(e.auth ? { auth: e.auth } : {}),
          can: { install: !!r.install && found?.kind === "not_found", login: !!r.login && here, logout: !!r.logout && e.auth?.state === "logged_in", upgrade: !!r.upgrade && !!upgradable(found) },
          ...(r.installLines ? { lines: r.installLines.map((l) => ({ line: l.line, description: l.description })) } : {}),
          ...(e.update ? { update: e.update } : {}),
          ...(e.job ? { job: e.job } : {}),
          ...(e.quota ? { quota: e.quota } : {}),
        };
      }),
    on(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async check(id, { updates = false } = {}) {
      const which = id === undefined ? [...entries.values()] : [entry(id)];
      await Promise.all(which.filter((e) => e.job?.state !== "running").map((e) => look(e, updates)));
    },

    async readQuota(ids) {
      const read = async (e: Entry) => {
        const { runtime: r } = e;
        const found = e.found ?? (await probe(r).catch(() => null));
        if (found?.kind !== "available") return void delete e.quota;
        const got = await r.accountUsage!(found, { timeoutMs: QUOTA_MS, limitResetDetails: false }).catch(() => null);
        e.quota = quotaView(got, now(), e.quota);
      };
      await Promise.all(
        [...entries.values()].map((e) => {
          if (!e.runtime.accountUsage) return;
          if (!ids.includes(e.runtime.id)) return void delete e.quota;
          e.reading ??= read(e).finally(() => {
            delete e.reading;
            changed();
          });
          return e.reading;
        }),
      );
    },

    install(id, line) {
      const { runtime: r } = entry(id);
      if (!r.install) throw new Refused("unsupported", `${id} has no installer`);
      work(id, "install", async (_, job, tell) => {
        const got = await r.install!({
          ...(line ? { line } : {}),
          onProgress(p) {
            const measured = p.completed !== undefined && p.total ? { done: p.completed, total: p.total } : {};
            job.step = { index: p.stageIndex, of: p.totalStages, label: p.step.label ?? p.step.display, ...measured };
            tell();
          },
        });
        if (got.kind === "installed" || got.kind === "already_installed") return { state: "done" };
        if (got.kind === "unsupported") return failed(got.reason, got.detail);
        return failed(got.reason ?? "installer_failed", tail(got.output));
      });
    },

    login(id) {
      const e = entry(id);
      const { login } = e.runtime;
      if (!login) throw new Refused("unsupported", `${id} has no sign-in the daemon can run`);
      const installation = available(e);
      work(id, "login", async (_, job, tell) => {
        const stop = new AbortController();
        e.stop = stop;
        const interaction = {
          signal: stop.signal,
          onEvent(ev: Parameters<Parameters<typeof login>[1]["onEvent"]>[0]) {
            if (ev.kind === "auth_url") job.url = ev.url;
            else if (ev.kind === "device_code") {
              job.url = ev.verificationUri;
              job.code = ev.userCode;
            } else job.info = ev.message;
            tell();
          },
          prompt: (p: Parameters<Parameters<typeof login>[1]["prompt"]>[0]) =>
            new Promise<string>((resolve, reject) => {
              const ask = ++asks;
              const over = () => {
                if (job.ask?.id === ask) delete job.ask;
                delete e.answer;
                tell();
              };
              const gone = () => {
                over();
                reject(new Error("the sign-in no longer waits for this"));
              };
              job.ask = { id: ask, kind: p.kind, message: p.message, ...(p.kind === "select" ? { options: p.options.map((x) => ({ id: x.id, label: x.label })) } : {}) };
              e.answer = (text) => {
                over();
                resolve(text);
              };
              p.signal?.addEventListener("abort", gone, { once: true });
              stop.signal.addEventListener("abort", gone, { once: true });
              tell();
            }),
        };
        // The app opens the page: the daemon may run where no browser can.
        let got = await login(installation, interaction, { openBrowser: false });
        if (got.kind === "unsupported" && got.reason === "browser_suppression_unavailable") got = await login(installation, interaction, {});
        if (got.kind === "logged_in") return { state: "done" };
        if (got.kind === "cancelled") return { state: "cancelled" };
        return failed(got.reason, got.detail);
      });
    },

    logout(id) {
      const e = entry(id);
      const { logout } = e.runtime;
      if (!logout) throw new Refused("unsupported", `${id} has no sign-out the daemon can run`);
      const installation = available(e);
      work(id, "logout", async () => {
        const got = await logout(installation);
        return got.kind === "logged_out" ? { state: "done" } : failed(got.reason, got.detail);
      });
    },

    upgrade(id) {
      const e = entry(id);
      const { upgrade } = e.runtime;
      const installation = upgradable(e.found);
      if (!upgrade || !installation) throw new Refused("unsupported", `${id} has no copy the daemon can upgrade`);
      work(id, "upgrade", async () => {
        const got = await upgrade(installation);
        if (got.kind === "upgraded") return { state: "done", version: versionOf(got.to) };
        if (got.kind === "current") return { state: "done", version: versionOf(got.version) };
        if (got.kind === "unchanged") return failed("unchanged", tail(got.output));
        if (got.kind === "unsupported") return failed(got.reason, got.detail);
        return failed(got.reason ?? "unknown", tail(got.output));
      });
    },

    reply(id, ask, text) {
      const e = entry(id);
      if (!e.answer || e.job?.ask?.id !== ask) throw new Refused("settled", "the sign-in no longer waits for this");
      e.answer(text.trim());
    },
    cancel(id) {
      const e = entry(id);
      if (!e.stop) throw new Refused("settled", `${id}: nothing to cancel`);
      e.stop.abort();
    },

    async plan(id, line) {
      const { runtime: r } = entry(id);
      if (!r.installPlan) return { ok: false, reason: "bundled" };
      const p = await r.installPlan(line ? { line } : {});
      const steps = p.steps?.map((s) => s.display);
      if (p.kind === "plan") return { ok: true, steps: steps ?? [], source: p.source };
      return { ok: false, reason: p.reason, ...(p.detail ? { detail: p.detail } : {}), ...(steps ? { steps } : {}), ...(p.source ? { source: p.source } : {}) };
    },

    models(id, cwd) {
      const e = entry(id);
      const key = cwd ?? "";
      const kept = e.models.get(key);
      if (kept && now() - kept.at < (o.modelsMs ?? 60_000)) return kept.got;
      const ask = async (): Promise<ModelsView> => {
        const found = await probe(e.runtime);
        if (found.kind !== "available" || !e.runtime.listModels) return { ok: false, reason: "unavailable" };
        const got = await e.runtime.listModels(found, { timeoutMs: 40_000, ...(cwd ? { cwd } : {}) });
        if (got.kind === "unauthenticated") return { ok: false, reason: "logged_out", ...(got.detail ? { detail: got.detail } : {}) };
        if (got.kind === "unsupported") return { ok: false, reason: "unavailable", detail: got.reason };
        return {
          ok: true,
          models: got.models.map((m) => {
            const provider = m.provider?.displayName ?? m.provider?.id;
            const efforts = optionsOf(m.effortLevels, m.effortDetails);
            const tiers = optionsOf(m.serviceTiers, m.serviceTierDetails);
            return {
              id: m.id,
              ...(m.displayName ? { name: m.displayName } : {}),
              ...(m.default ? { default: true as const } : {}),
              ...(provider ? { provider } : {}),
              ...(m.disabled ? { disabled: m.disabled.reason } : {}),
              ...(efforts ? { efforts } : {}),
              ...(efforts && m.defaultEffort ? { effort: m.defaultEffort } : {}),
              ...(tiers ? { tiers } : {}),
              ...(tiers && m.defaultServiceTier && tiers.some((t) => t.id === m.defaultServiceTier) ? { tier: m.defaultServiceTier } : {}),
            };
          }),
        };
      };
      const got = ask().catch((x): ModelsView => ({ ok: false, reason: "unavailable", detail: tail(message(x)) }));
      e.models.set(key, { at: now(), got });
      // A failure is asked again at once.
      void got.then((v) => {
        if (!v.ok) e.models.delete(key);
      });
      return got;
    },

    close() {
      closed = true;
      for (const e of entries.values()) e.stop?.abort();
    },
  };
}
