// The example extension (`examples/field-notes`) on a desk whose plugin server
// is made up here: for design frames and tests.
import activate from "../../examples/field-notes/extension/FieldNotes";
import type { PaHome } from "../../protocol/src/extension.ts";
import type { FetchAsk } from "../../protocol/src/index.ts";
import { ui } from "../screens/Extensions";
import type { Desk, Fetched, NotFetched } from "./desk";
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
  const installed = [{ id: "com.example.pahome.field-notes", version: "1.0.0" }, ...more].map((x) => ({ id: x.id, version: x.version, build: 1, api: "api" in x && x.api ? x.api : "1.0", state: "state" in x && x.state ? x.state : ("running" as const) }));
  extended.went([{ id: "com.example.pahome.field-notes", ok: true }, ...done], installed);
  return extended;
}

/** One that breaks where it is drawn, one that does not start, one for another version. */
export const troubled = [
  {
    id: "com.example.pahome.broken",
    version: "0.3.0",
    activate: (home: PaHome) => {
      home.addSection({ id: "broken", label: "坏掉的一页", count: () => (undefined as unknown as { n: number }).n, view: () => { throw new Error("tides is not defined"); } });
      home.addOverview({ id: "broken", title: "坏掉的一块", view: () => { throw new Error("tides is not defined"); } });
    },
  },
  { id: "com.example.pahome.never", version: "0.1.0", activate: () => { throw new Error("no server to talk to"); } },
  { id: "com.example.pahome.old", version: "4.0.0", api: "2.0", state: "incompatible" as const },
];
