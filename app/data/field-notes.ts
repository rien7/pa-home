// The example extension (`examples/field-notes`) on a desk whose plugin server
// is made up here: for design frames and tests.
import type { StorageModule } from "nsh";

import activate from "../../examples/field-notes/extension/FieldNotes";
import type { PaHome } from "../../protocol/src/extension.ts";
import type { FetchAsk, OfferView, SourceView } from "../../protocol/src/index.ts";
import { ui } from "../screens/Extensions";
import { type Engine, type Shop, shopOf } from "./shop";
import type { Desk, Fetched, NoPackage, NotFetched } from "./desk";
import { type ExtensionHost, extensionHost } from "./extensions";

const NOTES = [
  { id: "n3", place: "北山", text: "山脊上的杜鹃开了第一批" },
  { id: "n2", place: "", text: "桥边有一窝斑鸠" },
  { id: "n1", place: "河口", text: "退潮以后滩上全是招潮蟹" },
];

/** The desk with a server that keeps notes. `asked`: what it was asked. */
export function notesDesk<D extends Desk>(desk: D, o: { asked?: (to: { agent: string; plugin: string; part: string }, ask: FetchAsk) => void; problem?: NotFetched; status?: number } = {}): D {
  let notes = [...NOTES];
  const answer = (status: number, body?: unknown): Fetched => ({ status, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(body === undefined ? "" : JSON.stringify(body)).buffer as ArrayBuffer });
  return {
    ...desk,
    async fetch(to: { agent: string; plugin: string; part: string }, ask: FetchAsk) {
      o.asked?.(to, ask);
      if (o.problem) return o.problem;
      if (o.status) return answer(o.status);
      if (ask.method === "POST") {
        notes = [{ id: `n${notes.length + 1}`, place: "", text: (JSON.parse(ask.body!) as { text: string }).text }, ...notes];
        return answer(201);
      }
      if (ask.method === "DELETE") {
        notes = notes.filter((n) => !ask.url.endsWith(`/${n.id}`));
        return answer(204);
      }
      return answer(200, { notes });
    },
  };
}

/** The extension, running. `more`: others beside it, as `Extensions.activate` runs them. */
export function notesExtended(desk: Desk, more: { id: string; version: string; activate?: (home: PaHome) => void; state?: "incompatible"; api?: string }[] = []): ExtensionHost {
  const extended = extensionHost(desk, ui);
  activate(extended.home);
  const done = more.filter((x) => x.activate).map((x) => {
    try {
      x.activate!(extended.home);
      return { id: x.id, ok: true };
    } catch (error) {
      return { id: x.id, ok: false, error };
    }
  });
  const installed = [{ id: "com.rien7.pahome.field-notes", version: "1.0.0" }, ...more].map((x) => ({ id: x.id, version: x.version, build: 1, api: "api" in x && x.api ? x.api : "1.0", state: "state" in x && x.state ? x.state : ("running" as const) }));
  extended.went([{ id: "com.rien7.pahome.field-notes", ok: true }, ...done], installed);
  return extended;
}

const AT = "https://example.com/pa-home/index.json";
/** What two made-up sources have, and two that cannot be read. */
export const sourced: SourceView[] = [
  {
    source: AT,
    name: "示例扩展",
    offers: [
      { id: "com.rien7.pahome.field-notes", name: "野外笔记", description: "路上记下的，按地方放。要先装 field-notes 插件", version: "1.1.0", api: "1.0", url: "https://example.com/pa-home/field-notes-1.1.0.nshpkg" },
      { id: "org.example.tides", name: "潮汐", description: "今天的高潮和低潮，放在现在那一页", version: "0.4.0", api: "1.0", url: "https://example.com/pa-home/tides-0.4.0.nshpkg" },
      { id: "org.example.stars", name: "星图", version: "2.0.0", api: "2.0", url: "https://example.com/pa-home/stars-2.0.0.nshpkg" },
    ],
    skipped: 1,
  },
  { source: "https://example.org/extensions/index.json", offers: [] },
  { source: "https://example.net/index.json", offers: [], problem: { reason: "not_found", detail: "HTTP 404" } },
];

/** A shop on made-up sources, whose engine keeps what it is given only here. `refuse`: what nsh says to a package. */
export function playedShop(desk: Desk, extended: ExtensionHost, o: { sources?: SourceView[]; from?: Record<string, string>; got?: NoPackage; refuse?: string; fails?: string; kept?: (text: string) => void } = {}): Shop {
  const all = () => o.sources ?? sourced;
  let last: OfferView | undefined;
  const infos = new Map(extended.all().map((x) => [x.id, { id: x.id, version: x.version ?? "", build: 1, api: x.api ?? "1.0", state: x.state }]));
  const engine: Engine = {
    list: () => [...infos.values()],
    async install() {
      if (o.refuse) throw new Error(o.refuse);
      if (o.fails) return { id: last!.id, ok: false, error: new Error(o.fails) };
      infos.set(last!.id, { id: last!.id, version: last!.version, build: 2, api: "1.0", state: "running" });
      return { id: last!.id, ok: true };
    },
    uninstall: async (id) => void infos.delete(id),
  };
  const asked: Desk = {
    ...desk,
    extensions: async () => all().filter((x) => desk.snapshot()?.settings.sources?.includes(x.source)),
    async extension(source, id) {
      last = all().find((x) => x.source === source)?.offers.find((x) => x.id === id);
      return o.got ?? new ArrayBuffer(8);
    },
  };
  const storage = { getItem: async () => JSON.stringify(o.from ?? { "com.rien7.pahome.field-notes": AT }), setItem: async (_: string, v: string) => o.kept?.(v) } as unknown as StorageModule;
  return shopOf(asked, extended, engine, { storage });
}

/** One that breaks where it is drawn, one that does not start, one for another version. */
export const troubled = [
  {
    id: "com.rien7.pahome.broken",
    version: "0.3.0",
    activate: (home: PaHome) => {
      home.addSection({ id: "broken", label: "坏掉的一页", count: () => (undefined as unknown as { n: number }).n, view: () => { throw new Error("tides is not defined"); } });
      home.addOverview({ id: "broken", title: "坏掉的一块", view: () => { throw new Error("tides is not defined"); } });
    },
  },
  { id: "com.rien7.pahome.never", version: "0.1.0", activate: () => { throw new Error("no server to talk to"); } },
  { id: "com.rien7.pahome.old", version: "4.0.0", api: "2.0", state: "incompatible" as const },
];
