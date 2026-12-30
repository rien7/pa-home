// The plugins installed on this machine: directories in the common layout
// (`plugin.json`, `skills/`, `mcp.json`, `INSTRUCTIONS.md`), each copied into
// `<home>/plugins/<name>/`, so that what the agents run does not change under
// them. Any agent can have one (`agent-packages.ts`). None of them is known
// here: what one is, it says itself.
//
// What a server of one runs on this machine it runs only once the owner looked
// at it: the approvals are here too, for every agent. So is the approval of
// its code (`plugin-code.ts`), which runs in this process: of all its files as
// they are, by their hash. What is imported is a copy named by that hash
// (`.code/<hash>`), checked again when it is made.

import type { Database } from "bun:sqlite";
import { randomBytes } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { chmod, copyFile, lstat, mkdir, readdir, realpath, rename, rm, stat, symlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import type { TrustStore } from "@rien7/agent/kit";
import { type LoadedPlugin, loadPlugin, PluginLoadError } from "@rien7/agent/kit/external";
import { dirSkills } from "@rien7/agent/kit/skills-fs";
import type { PackageCode, PackageView } from "../../protocol/src/index.ts";
import { expand } from "./home.ts";
import { entryOf, eventsOf, filesOf, settingsOf } from "./plugin-code.ts";
import { PLUGIN } from "./plugins.ts";
import { Refused } from "./refused.ts";

/** What the agents' own parts are called: two of one name cannot be in one agent. */
const RESERVED = new Set([PLUGIN, "memory", "todo", "projects", "owner-line", "mounts", "outside", "reminders", "crew", "asks", "journal", "contacts", "agent-peers", "screen", "host", "demo"]);
const MAX_FILES = 20_000;
const MAX_BYTES = 300 * 1024 * 1024;

export interface PackageStore {
  list(): PackageView[];
  get(name: string): PackageView | null;
  put(p: PackageView): void;
  remove(name: string): void;
  trust: TrustStore;
}

export function packageStore(db: Database): PackageStore {
  type Raw = { body: string };
  // One installed before plugins said what is set for them: what it needs is a secret each.
  const open = (r: Raw) => {
    const p = JSON.parse(r.body) as PackageView;
    return p.settings ? p : { ...p, settings: settingsOf({}, p.needs ?? []) };
  };
  return {
    list: () => (db.query("select body from packages order by name").all() as Raw[]).map(open),
    get: (name) => {
      const r = db.query("select body from packages where name = ?").get(name) as Raw | null;
      return r && open(r);
    },
    put: (p) => void db.query("insert into packages (name, body) values (?, ?) on conflict (name) do update set body = excluded.body").run(p.name, JSON.stringify(p)),
    remove: (name) => void db.query("delete from packages where name = ?").run(name),
    trust: {
      get: async (hash) => (db.query("select by, at from trust where hash = ?").get(hash) as { by: string; at: number } | null) ?? undefined,
      put: async (hash, { by, at }) => void db.query("insert into trust (hash, by, at) values (?, ?, ?) on conflict (hash) do update set by = excluded.by, at = excluded.at").run(hash, by, at),
      revoke: async (hash) => void db.query("delete from trust where hash = ?").run(hash),
    },
  };
}

/** Its code as it may be imported now; `problem`: why not. Null: it has none. */
export type CodeAt = { module: string; hash: string } | { problem: "untrusted" | "changed" | "failed"; detail?: string } | null;

export interface Packages {
  list(): PackageView[];
  /** Where it is; null: it is not here. */
  dir(name: string): string | null;
  /** Its code, approved and as approved. */
  code(name: string): Promise<CodeAt>;
  /** Let its code run as it is now (`hash`: what the owner saw), or no longer. */
  trustCode(name: string, approval: { hash: string; by: string } | null): Promise<void>;
  /** Copies the directory in, over the one of that name; `was`: the version that was here. `from`: where it came from, when not the directory (a source). */
  install(path: string, from?: string): Promise<{ name: string; version?: string; was?: string }>;
  remove(name: string): Promise<void>;
  trust: TrustStore;
}

const within = (dir: string, p: string) => {
  const r = relative(dir, p);
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
};

/** A copy with nothing in it that leads out of it. */
async function copyInto(from: string, to: string): Promise<void> {
  let files = 0;
  let bytes = 0;
  const copy = async (rel: string): Promise<void> => {
    await mkdir(join(to, rel), { mode: 0o700 });
    for (const e of await readdir(join(from, rel))) {
      if (rel === "" && e === ".git") continue;
      const at = join(rel, e);
      const src = join(from, at);
      const s = await lstat(src);
      if (++files > MAX_FILES) throw new Refused("too_large", `more than ${MAX_FILES} files`);
      if (s.isSymbolicLink()) {
        const real = await realpath(src).catch(() => null);
        if (!real || !within(from, real)) throw new Refused("leads_outside", `${at} leads outside, or nowhere`);
        await symlink(relative(dirname(at), relative(from, real)) || ".", join(to, at));
      } else if (s.isDirectory()) await copy(at);
      else if (s.isFile()) {
        bytes += s.size;
        if (bytes > MAX_BYTES) throw new Refused("too_large", `more than ${MAX_BYTES >> 20} MB`);
        await copyFile(src, join(to, at));
        await chmod(join(to, at), s.mode & 0o100 ? 0o700 : 0o600);
      }
      // Sockets, pipes and devices are nothing of a plugin's.
    }
  };
  await copy("");
}

const word = (w: string) => (/^[^\s"'\\]+$/.test(w) ? w : JSON.stringify(w));

async function load(dir: string, env: Record<string, string>): Promise<LoadedPlugin> {
  try {
    return await loadPlugin(dir, { env, dataDir: "${PLUGIN_DATA}" });
  } catch (e) {
    if (e instanceof PluginLoadError) throw new Refused(e.reason === "name_invalid" ? "bad_name" : "no_manifest", e.message);
    throw e;
  }
}

/** What is in the directory, as the owner is shown it. */
async function look(dir: string, at: number, from: string, trust?: TrustStore): Promise<PackageView> {
  const needs = [...new Set((await load(dir, {})).parts.flatMap((p) => p.missing ?? []))].sort();
  // With each value as its name, nothing is missing and one sees where they go.
  const p = await load(dir, Object.fromEntries(needs.map((n) => [n, `\${${n}}`])));
  const problems: PackageView["problems"] = p.parts.flatMap((x) =>
    x.state === "failed" || x.state === "unsupported" ? [{ id: x.id, kind: x.kind, ...(x.name ? { name: x.name } : {}), state: x.state, ...(x.reason ? { reason: x.reason } : {}), ...(x.message ? { detail: x.message.replaceAll(`${dir}/`, "") } : {}) }] : [],
  );
  const given = p.manifest.skills;
  const paths = (given === undefined ? ["skills"] : typeof given === "string" ? [given] : [...given]).filter((d) => !p.parts.some((x) => x.id === `skills:${d}`));
  const skills: string[] = [];
  for (const d of paths)
    for (const s of await dirSkills(join(dir, d), { onSkip: (folder, reason) => void problems.push({ id: `skill:${folder}`, kind: "skill", name: folder, state: "failed", reason: "skill_invalid", detail: reason }) }).list().catch(() => [])) skills.push(s.name);
  const { description, version, instructions, private: hidden } = p.manifest as typeof p.manifest & { private?: unknown };
  const manifest = p.manifest as unknown as Record<string, unknown>;
  const entry = entryOf(manifest);
  let code: PackageCode | undefined;
  if (entry && typeof entry === "object") problems.push({ id: "daemon", kind: "code", state: "failed", reason: "code_invalid", detail: entry.problem });
  else if (entry && !existsSync(join(dir, entry))) problems.push({ id: "daemon", kind: "code", state: "failed", reason: "code_invalid", detail: `there is no ${entry}` });
  else if (entry) {
    const { hash, files } = await filesOf(dir);
    const trusted = await trust?.get(hash);
    code = { entry, hash, files, ...(trusted ? { trusted } : {}) };
  }
  return {
    id: p.name,
    name: p.name,
    ...(typeof description === "string" && description ? { description: description.slice(0, 500) } : {}),
    ...(typeof version === "string" && version ? { version: version.slice(0, 40) } : {}),
    at,
    from,
    servers: p.servers.map((s) => ("url" in s ? { name: s.name, kind: "url", at: s.url } : { name: s.name, kind: "command", at: [s.command, ...(s.args ?? [])].map((w) => word(w.replaceAll(dir, "."))).join(" ") })),
    skills,
    ...((instructions || existsSync(join(dir, "INSTRUCTIONS.md"))) && !p.parts.some((x) => x.id === "instructions") ? { instructions: true as const } : {}),
    ...(hidden === true ? { private: true as const } : {}),
    needs,
    settings: settingsOf(manifest, needs),
    ...(code ? { code } : {}),
    ...(code && eventsOf(manifest).length ? { events: eventsOf(manifest) } : {}),
    problems,
  };
}

export function createPackages(o: { store: PackageStore; home: string; now?: () => number }): Packages {
  const now = o.now ?? Date.now;
  const root = join(o.home, "plugins");
  // Left by an install that was cut off.
  rmSync(join(root, ".new"), { recursive: true, force: true });
  let queue: Promise<unknown> = Promise.resolve();
  /** One after another: two of one name would be in each other's way. */
  const next = <T>(f: () => Promise<T>): Promise<T> => {
    const r = queue.then(f);
    queue = r.catch(() => undefined);
    return r;
  };
  const dirOf = (name: string) => join(root, name);
  const codes = join(root, ".code");
  /** The copy of its files that its hash names, made once; null: the files are not those any more. */
  const copyOf = async (name: string, hash: string): Promise<string | null> => {
    const at = join(codes, hash);
    if (existsSync(at)) return at;
    const making = `${at}.${randomBytes(4).toString("hex")}`;
    await mkdir(codes, { recursive: true, mode: 0o700 });
    try {
      await copyInto(dirOf(name), making);
      if ((await filesOf(making)).hash !== hash) return null;
      await rename(making, at).catch((e) => {
        if (!existsSync(at)) throw e;
      });
      return at;
    } finally {
      await rm(making, { recursive: true, force: true });
    }
  };
  /** What is left of copies no plugin has now. */
  const tidy = async () => {
    const kept = new Set(o.store.list().flatMap((p) => (p.code ? [p.code.hash] : [])));
    for (const e of await readdir(codes).catch(() => [] as string[])) if (!kept.has(e)) await rm(join(codes, e), { recursive: true, force: true });
  };
  /** The view again, as its approval now is. */
  const relook = async (name: string) => {
    const was = o.store.get(name);
    if (!was?.code) return;
    const trusted = await o.store.trust.get(was.code.hash);
    const { trusted: _, ...code } = was.code;
    o.store.put({ ...was, code: { ...code, ...(trusted ? { trusted } : {}) } });
  };
  return {
    list: () => o.store.list(),
    dir: (name) => (o.store.get(name) && existsSync(dirOf(name)) ? dirOf(name) : null),
    trust: o.store.trust,
    async code(name) {
      const p = o.store.get(name);
      if (!p?.code) return null;
      if (!p.code.trusted || !(await o.store.trust.get(p.code.hash))) return { problem: "untrusted" };
      try {
        const at = await copyOf(name, p.code.hash);
        return at ? { module: join(at, p.code.entry), hash: p.code.hash } : { problem: "changed" };
      } catch (e) {
        return { problem: "failed", detail: e instanceof Error ? e.message : String(e) };
      }
    },
    trustCode: (name, approval) =>
      next(async () => {
        const p = o.store.get(name);
        if (!p?.code) throw new Refused("not_found", `${name} has no code`);
        if (approval) {
          if (approval.hash !== p.code.hash || (await filesOf(dirOf(name))).hash !== p.code.hash) throw new Refused("changed", "its files are not what was shown");
          await o.store.trust.put(p.code.hash, { by: approval.by, at: now() });
        } else await o.store.trust.revoke(p.code.hash);
        await relook(name);
      }),
    install: (given, came) =>
      next(async () => {
        if (!given.trim()) throw new Refused("not_found", "no directory given");
        const from = await realpath(expand(given.trim())).catch(() => null);
        if (!from || !(await stat(from)).isDirectory()) throw new Refused("not_found", `no directory ${given}`);
        // Its name first: what is no plugin is not copied.
        const { name } = await load(from, {});
        if (RESERVED.has(name.replaceAll(".", "-"))) throw new Refused("reserved", `${name} is the daemon's own`);
        if (within(root, from) || within(from, root)) throw new Refused("invalid", "it is the daemon's own directory");
        const staging = join(root, ".new", randomBytes(6).toString("hex"));
        await mkdir(join(root, ".new"), { recursive: true, mode: 0o700 });
        try {
          await copyInto(from, join(staging));
          const view = await look(staging, now(), came ?? from, o.store.trust);
          if (view.name !== name) throw new Refused("invalid", "it changed while it was copied");
          const was = o.store.get(name);
          const aside = `${staging}.was`;
          if (existsSync(dirOf(name))) await rename(dirOf(name), aside);
          try {
            await rename(staging, dirOf(name));
          } catch (e) {
            if (existsSync(aside)) await rename(aside, dirOf(name));
            throw e;
          }
          o.store.put(view);
          await rm(aside, { recursive: true, force: true });
          await tidy();
          return { name, ...(view.version ? { version: view.version } : {}), ...(was ? { was: was.version ?? "" } : {}) };
        } finally {
          await rm(staging, { recursive: true, force: true });
        }
      }),
    remove: (name) =>
      next(async () => {
        if (!o.store.get(name)) throw new Refused("not_found", `no plugin ${name}`);
        o.store.remove(name);
        await rm(dirOf(name), { recursive: true, force: true });
        await tidy();
      }),
  };
}
