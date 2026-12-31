// Makes `app/components/base/icon-paths.ts`: the icons of the app, each with its
// hover motion, from the data of kubai-icons-nsh (Kubai Line's shapes and the
// motions of their parts). Only the data is taken: the app draws and moves them
// itself (`Icon.tsx`, `icon-motion.ts`), so it builds no Rust.
//
//   bun scripts/kubai-icons.ts            downloads the crate from crates.io
//   bun scripts/kubai-icons.ts <line.ts>  reads an unpacked one's tsx/line.ts

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync, inflateSync } from "node:zlib";

const VERSION = "0.40.0";
/** Each icon of the app, and the constant of kubai-icons-nsh/line it is. */
const NAMES = {
  now: "Clock",
  tasks: "Layers",
  reminders: "Bell",
  memory: "NotebookText",
  contacts: "User",
  grants: "Key",
  streams: "MessageSquare",
  journal: "Logs",
  runtimes: "SquareTerminal",
  bridges: "Link",
  plugins: "Puzzle",
  usage: "ChartBar",
  // Not `Sliders`: its knobs cut the lines by masks, which the canvas does not draw.
  settings: "Settings",
  add: "Plus",
  projects: "Folder",
  todos: "ListChecks",
  more: "MoreHorizontal",
  chevron: "ChevronRight",
  back: "ChevronLeft",
  check: "Check",
  plus: "Plus",
  up: "ArrowUp",
  down: "ArrowDown",
} as const;
/** The stroke width the app draws at (1.5pt at 16pt): the shapes drawn nearest it. */
const WIDTH = 2.25;

const source = async () => {
  if (process.argv[2]) return readFileSync(process.argv[2], "utf8");
  const dir = mkdtempSync(join(tmpdir(), "kubai-icons-"));
  try {
    const res = await fetch(`https://crates.io/api/v1/crates/kubai-icons-nsh/${VERSION}/download`, { headers: { "user-agent": "pa-home icon generator" } });
    if (!res.ok) throw new Error(`crates.io: ${res.status}`);
    writeFileSync(join(dir, "crate.tar.gz"), new Uint8Array(await res.arrayBuffer()));
    const tar = Bun.spawnSync(["tar", "-xzf", "crate.tar.gz"], { cwd: dir });
    if (tar.exitCode !== 0) throw new Error(tar.stderr.toString());
    return readFileSync(join(dir, `kubai-icons-nsh-${VERSION}`, "tsx", "line.ts"), "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

type Part = { d: string; s?: 1; f?: 1; w?: [number, number]; dash?: [string[], number]; bend?: string };
type Layer = { l: string; kids: (Layer | Part)[] };

const unpack = (data: string): unknown => {
  const bytes = Buffer.from(data, "base64");
  let json: Buffer;
  try {
    json = inflateSync(bytes);
  } catch {
    json = inflateRawSync(bytes);
  }
  return JSON.parse(json.toString("utf8"));
};

/** The markup of one look: groups that are layers, and paths. Nothing else is in the icons used. */
const parse = (svg: string): Layer => {
  const root: Layer = { l: "", kids: [] };
  const open = [root];
  const tag = /<(\/?)(g|path)\b([^>]*?)(\/?)>/g;
  let at = 0;
  for (let m = tag.exec(svg); m; m = tag.exec(svg)) {
    if (svg.slice(at, m.index).trim()) throw new Error(`unexpected markup: ${svg.slice(at, m.index)}`);
    at = tag.lastIndex;
    const [, closing, name, attrs] = m;
    if (name === "g" && closing) {
      open.pop();
      continue;
    }
    const attr = (k: string) => attrs!.match(new RegExp(` ${k}="([^"]*)"`))?.[1];
    if (name === "g") {
      const l = attr("data-l");
      if (!l) throw new Error("a group that is no layer");
      const layer: Layer = { l, kids: [] };
      open.at(-1)!.kids.push(layer);
      open.push(layer);
      continue;
    }
    let d = attr("d")!;
    const part: Part = { d };
    const bent = d.match(/^@\[([^\]]+)\]/);
    if (bent) [part.bend, part.d] = [bent[1], d.slice(bent[0].length)];
    d = part.d;
    const stroke = attr("stroke"), fill = attr("fill");
    if (stroke && stroke !== "none") {
      if (stroke !== "@ink") throw new Error(`stroke ${stroke}`);
      part.s = 1;
      const w = attr("stroke-width")?.match(/^@sw\{([^;]+);([^}]+)\}$/);
      if (!w) throw new Error("a stroke with no width");
      if (w[1] !== "1" || w[2] !== "0") part.w = [Number(w[1]), Number(w[2])];
      const dash = attrs!.match(/@d\{([^;]+);([^}]+)\}/);
      if (dash) part.dash = [dash[1]!.split("|"), Number(dash[2])];
    }
    if (fill && fill !== "none") {
      if (fill !== "@ink") throw new Error(`fill ${fill}`);
      part.f = 1;
    }
    open.at(-1)!.kids.push(part);
  }
  if (root.kids.length !== 1 || !("l" in root.kids[0]!)) throw new Error("not one layer at the top");
  return root.kids[0] as Layer;
};

const line = await source();
const out: Record<string, { svg: Layer; fx: unknown[]; ghost: string[] }> = {};
for (const [name, constant] of Object.entries(NAMES)) {
  const data = line.match(new RegExp(`export const ${constant}\\b[^"]*"([^"]+)"`))?.[1];
  if (!data) throw new Error(`no ${constant} in kubai-icons-nsh/line`);
  const looks = unpack(data) as { svg: string; fx: unknown[]; ghost: string[]; v?: string; g: number }[];
  // The first of those drawn nearest the width, as kubai-icons picks.
  const best = looks.filter((x) => (x.v ?? "outline") === "outline").reduce((a, b) => (Math.abs(b.g - WIDTH) < Math.abs(a.g - WIDTH) ? b : a));
  out[name] = { svg: parse(best.svg), fx: best.fx, ghost: best.ghost };
}

const lines = Object.entries(out).map(([name, icon]) => `  /** \`${NAMES[name as keyof typeof NAMES]}\` */\n  ${name}: ${JSON.stringify(icon)},`);
writeFileSync(
  join(import.meta.dir, "..", "app", "components", "base", "icon-paths.ts"),
  `// The icons: Kubai Line's (Kubai087, https://github.com/kubai087/kubai-icons),
// used in this app's interface as its license allows (section 2: in your own
// products, not handed on as an icon set). Each is its layers (groups of
// paths on a 24pt grid, stroked \`s\` or filled \`f\`) and the motion of them
// when the pointer comes over it. Made by \`bun scripts/kubai-icons.ts\` from
// kubai-icons-nsh ${VERSION}: do not change it by hand.
import type { IconName } from "./Icon";
import type { KubaiIcon } from "./icon-motion";

export const icons = {
${lines.join("\n")}
} satisfies Record<IconName, KubaiIcon>;
`,
);
console.log(`wrote ${Object.keys(out).length} icons`);
