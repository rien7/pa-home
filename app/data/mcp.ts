// What people have at hand for an MCP server is often the JSON other programs
// take (`{"mcpServers": {"name": {"command", "args", "env"}}}`, or with `url`
// and `headers`). Pasted into the form, it fills it in.

export interface Pasted {
  name?: string;
  at: string;
  values: { name: string; value: string }[];
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** One word of a command line, quoted when it has to be. */
const word = (w: string) => (/^[\w@%+=:,./~$-]+$/.test(w) ? w : w.includes("'") ? `"${w.replace(/(["\\])/g, "\\$1")}"` : `'${w}'`);

/** A name its tools can carry: `My Server` → `my-server`. */
export const toolName = (n: string) =>
  n
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/, "");

/** The first server in it; null: it is none of these. */
export function pasted(text: string): Pasted | null {
  if (!text.trim().startsWith("{")) return null;
  let all: unknown;
  try {
    all = JSON.parse(text);
  } catch {
    return null;
  }
  const one = (v: unknown, name?: string): Pasted | null => {
    if (!isObject(v)) return null;
    const pairs = (x: unknown) => (isObject(x) ? Object.entries(x).map(([n, value]) => ({ name: n, value: String(value) })) : []);
    const named = name && toolName(name) ? { name: toolName(name) } : {};
    if (typeof v.url === "string") return { ...named, at: v.url, values: pairs(v.headers) };
    if (typeof v.command !== "string") return null;
    return { ...named, at: [v.command, ...(Array.isArray(v.args) ? v.args.map(String) : [])].map(word).join(" "), values: pairs(v.env) };
  };
  if (!isObject(all)) return null;
  const direct = one(all);
  if (direct) return direct;
  const list = isObject(all.mcpServers) ? all.mcpServers : isObject(all.servers) ? all.servers : all;
  for (const [name, v] of Object.entries(list)) {
    const found = one(v, name);
    if (found) return found;
  }
  return null;
}
