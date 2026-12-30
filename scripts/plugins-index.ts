// Makes `plugins/index.json`, the index of the plugins in this repository
// (`docs/plugins.md`): each directory of `plugins/` with a `plugin.json`, every
// file of it but its tests, each with its sha256. The daemon fetches a plugin
// by this list and refuses a file whose hash is not the one listed.
//
//   bun scripts/plugins-index.ts           write it
//   bun scripts/plugins-index.ts --check   only say whether it is as it should be

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Not part of what is installed. */
const LEFT_OUT = new Set(["test", "node_modules"]);

export function filesIn(dir: string, rel = ""): { path: string; sha256: string; exec?: true }[] {
  const out: { path: string; sha256: string; exec?: true }[] = [];
  for (const e of readdirSync(join(dir, rel)).sort()) {
    if (e.startsWith(".") || (!rel && LEFT_OUT.has(e))) continue;
    const at = rel ? `${rel}/${e}` : e;
    const s = lstatSync(join(dir, at));
    if (s.isDirectory()) out.push(...filesIn(dir, at));
    else if (s.isFile()) out.push({ path: at, sha256: createHash("sha256").update(readFileSync(join(dir, at))).digest("hex"), ...(s.mode & 0o100 ? { exec: true as const } : {}) });
  }
  return out;
}

export function indexOf(root: string) {
  const plugins = readdirSync(root)
    .sort()
    .filter((d) => !d.startsWith(".") && existsSync(join(root, d, "plugin.json")))
    .map((d) => {
      const m = JSON.parse(readFileSync(join(root, d, "plugin.json"), "utf8")) as { name?: string; version?: string; description?: string };
      if (m.name !== d) throw new Error(`plugins/${d}: its plugin.json names it ${JSON.stringify(m.name)}`);
      if (typeof m.version !== "string") throw new Error(`plugins/${d}: its plugin.json has no version`);
      return { name: m.name, version: m.version, ...(m.description ? { description: m.description } : {}), url: `${d}/`, files: filesIn(join(root, d)) };
    });
  return `${JSON.stringify({ name: "pa-home", extensions: [], plugins }, null, 2)}\n`;
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..", "plugins");
  const made = indexOf(root);
  const at = join(root, "index.json");
  const now = existsSync(at) ? readFileSync(at, "utf8") : "";
  if (process.argv.includes("--check")) {
    if (now !== made) {
      console.error("plugins/index.json is not as the plugins are: run `bun scripts/plugins-index.ts`");
      process.exit(1);
    }
  } else if (now !== made) {
    writeFileSync(at, made);
    console.log("plugins/index.json written");
  }
}
