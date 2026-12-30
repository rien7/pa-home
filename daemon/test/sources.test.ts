// Sources of extensions: what an index may say, and what comes of a package.
// The sources are made up here, on this machine.
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { PackageRefused, SourceView } from "../../protocol/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { MAX_PACKAGE, sourceAddress } from "../src/sources.ts";
import { makePlace, type Place } from "./place.ts";

/** Bytes that begin as an nsh package of this id does; `host`: the app it is an extension of. */
const packed = (id: string, host?: string): Uint8Array<ArrayBuffer> => {
  const header = new TextEncoder().encode(JSON.stringify({ app: { id, version: "1.0.0" }, ...(host ? { extension: { host, api: "1.0" } } : {}), files: [] }));
  const out = new Uint8Array(12 + header.length + 3);
  out.set([0x4e, 0x53, 0x48, 0x50, 2, 0, 1, 0]);
  new DataView(out.buffer).setUint32(8, header.length, true);
  out.set(header, 12);
  return out;
};
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

let web: ReturnType<typeof Bun.serve>;
let files: Record<string, () => Response>;
let asked: string[];
let place: Place;
let desk: Desk;
let served: ReturnType<typeof serveDesk>;

beforeAll(() => {
  web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (asked.push(new URL(req.url).pathname), files[new URL(req.url).pathname]?.() ?? new Response("no", { status: 404 })) });
});
afterAll(() => web.stop(true));
beforeEach(() => {
  asked = [];
  files = {};
  place = makePlace();
  const runtimes = createRuntimes({ list: [] });
  desk = createDesk({ host: place.host(), runtimes, settleMs: 5, tickMs: 50 });
  served = serveDesk(desk, runtimes, { port: 0, token: "t" });
});
afterEach(async () => {
  served.stop();
  await desk.close();
  place.gone();
});

const at = (path: string) => `http://127.0.0.1:${web.port}${path}`;
const get = (path: string) => fetch(`${served.url}${path}`, { headers: { authorization: "Bearer t" } });
const use = (...sources: string[]) => desk.command({ kind: "settings_update", settings: { sources } });
const all = async () => (await (await get("/extensions")).json()) as SourceView[];
const take = (source: string, id: string) => get(`/extension?source=${encodeURIComponent(source)}&id=${id}`);
const index = (extensions: unknown[], name?: string) => () => Response.json({ ...(name ? { name } : {}), extensions });

test("a source is an https address, or one on this machine; a directory means its index.json", () => {
  expect(["https://example.com/pa", "https://example.com/pa/#top", " https://example.com/pa/index.json?v=2 ", "https://example.com", "http://127.0.0.1:8080/x/"].map(sourceAddress)).toEqual([
    "https://example.com/pa/index.json", "https://example.com/pa/index.json", "https://example.com/pa/index.json?v=2", "https://example.com/index.json", "http://127.0.0.1:8080/x/index.json",
  ]);
  expect(["http://example.com/pa", "https://user:pw@example.com/pa", "file:///etc", "example.com", ""].map(sourceAddress)).toEqual([null, null, null, null, null]);
});

test("they are a setting: kept whole, once each, put back by an undo", async () => {
  expect(await use("https://example.com/pa", "https://example.com/pa/")).toEqual({ ok: true });
  expect((await desk.snapshot()).settings.sources).toEqual(["https://example.com/pa/index.json"]);
  expect(await use("http://example.com/pa")).toMatchObject({ ok: false, code: "invalid", field: "sources" });
  const [done] = await desk.actions();
  expect(done!.did).toEqual({ kind: "settings_update", setting: "sources", was: {}, now: { sources: ["https://example.com/pa/index.json"] } });
  await desk.command({ kind: "action_undo", id: done!.id });
  expect((await desk.snapshot()).settings.sources).toBeUndefined();
});

test("the catalog is what each index says, nothing downloaded; what makes no sense is counted", async () => {
  files["/a/index.json"] = index(
    [
      { id: "org.example.tides", name: "Tides", description: "High  and\nlow", version: "1.2.0", api: "1.0", url: "tides.nshpkg", sha256: "a".repeat(64) },
      { id: "org.example.plain", version: "2", url: at("/b/plain.nshpkg") },
      { id: "org.example.tides", version: "9.0.0", url: "again.nshpkg" },
      { id: "../up", version: "1", url: "x" },
      { id: "org.example.far", version: "1", url: "http://example.com/x.nshpkg" },
      { id: "org.example.hash", version: "1", url: "x", sha256: "short" },
      { id: "org.example.version", version: "newest", url: "x" },
      "what",
    ],
    "Made up",
  );
  files["/page/index.json"] = () => new Response("<!doctype html>");
  files["/moved/index.json"] = () => new Response(null, { status: 302, headers: { location: "/a/index.json" } });
  files["/away/index.json"] = () => new Response(null, { status: 302, headers: { location: "http://example.com/index.json" } });
  files["/big/index.json"] = () => new Response(new Uint8Array(1024 * 1024 + 1));
  await use(at("/a"), at("/page"), at("/none"), at("/moved"), at("/away"), at("/big"));
  const [a, page, none, moved, away, big] = await all();
  expect(a).toEqual({
    source: at("/a/index.json"),
    name: "Made up",
    offers: [
      { id: "org.example.tides", name: "Tides", description: "High and low", version: "1.2.0", api: "1.0", url: at("/a/tides.nshpkg") },
      { id: "org.example.plain", name: "org.example.plain", version: "2", url: at("/b/plain.nshpkg") },
    ],
    skipped: 6,
  });
  expect([page, none, away, big].map((s) => [s!.offers.length, s!.problem?.reason])).toEqual([[0, "invalid"], [0, "not_found"], [0, "unreachable"], [0, "too_large"]]);
  expect(moved!.offers.length).toBe(2);
  expect(asked.some((p) => p.endsWith(".nshpkg"))).toBe(false);
});

test("a package comes when it is asked for, whole and as it was listed", async () => {
  const [tides, other] = [packed("org.example.tides"), packed("org.example.other")];
  files["/a/index.json"] = index([
    { id: "org.example.tides", version: "1", url: "tides.nshpkg", sha256: sha(tides).toUpperCase() },
    { id: "org.example.unhashed", version: "1", url: "unhashed.nshpkg" },
    { id: "org.example.damaged", version: "1", url: "tides.nshpkg", sha256: sha(other) },
    { id: "org.example.liar", version: "1", url: "other.nshpkg" },
    { id: "org.example.gone", version: "1", url: "gone.nshpkg" },
    { id: "org.example.big", version: "1", url: "big.nshpkg" },
  ]);
  files["/a/tides.nshpkg"] = () => new Response(tides);
  files["/a/other.nshpkg"] = () => new Response(other);
  files["/a/unhashed.nshpkg"] = () => new Response("a format of tomorrow");
  files["/a/big.nshpkg"] = () => new Response(new Uint8Array(MAX_PACKAGE + 1));
  const source = at("/a/index.json");
  await use(source);
  const ok = await take(source, "org.example.tides");
  expect([ok.status, new Uint8Array(await ok.arrayBuffer())]).toEqual([200, tides]);
  // What cannot be read here is left to nsh, which checks every package.
  expect(await (await take(source, "org.example.unhashed")).text()).toBe("a format of tomorrow");
  const no = async (id: string, from = source) => {
    const r = await take(from, id);
    return [r.status, ((await r.json()) as PackageRefused).reason];
  };
  expect(await no("org.example.damaged")).toEqual([502, "damaged"]);
  expect(await no("org.example.liar")).toEqual([502, "other"]);
  expect(await no("org.example.gone")).toEqual([404, "not_found"]);
  expect(await no("org.example.big")).toEqual([413, "too_large"]);
  expect(await no("org.example.nowhere")).toEqual([404, "not_found"]);
  // Only from the sources the owner gave.
  expect(await no("org.example.tides", at("/b/index.json"))).toEqual([404, "not_found"]);
  expect((await fetch(`${served.url}/extensions`)).status).toBe(401);
});

test("a source may list an extension once for each app built on pa-home; each is given to the app it is for", async () => {
  const [home, center, wrong] = [packed("org.example.tides", "com.rien7.pahome"), packed("org.example.tides", "org.example.center"), packed("org.example.liar", "org.example.elsewhere")];
  files["/h/index.json"] = index([
    { id: "org.example.tides", version: "1.0.0", url: "home.nshpkg", sha256: sha(home) },
    { id: "org.example.tides", version: "1.0.0", host: "org.example.center", url: "center.nshpkg", sha256: sha(center) },
    // Said twice for one app: the first is it.
    { id: "org.example.tides", version: "9.0.0", host: "org.example.center", url: "center.nshpkg" },
    { id: "org.example.liar", version: "1.0.0", host: "org.example.center", url: "wrong.nshpkg" },
    { id: "org.example.odd", version: "1.0.0", host: "../up", url: "home.nshpkg" },
  ]);
  files["/h/home.nshpkg"] = () => new Response(home);
  files["/h/center.nshpkg"] = () => new Response(center);
  files["/h/wrong.nshpkg"] = () => new Response(wrong);
  const source = at("/h/index.json");
  await use(source);
  const [view] = await all();
  expect(view!.offers.map((o) => [o.id, o.version, o.host ?? null])).toEqual([
    ["org.example.tides", "1.0.0", null],
    ["org.example.tides", "1.0.0", "org.example.center"],
    ["org.example.liar", "1.0.0", "org.example.center"],
  ]);
  expect(view!.skipped).toBe(2);
  const bytes = async (r: Response) => [r.status, new Uint8Array(await r.arrayBuffer())];
  // Without a host, pa-home's: as an app from before hosts asks.
  expect(await bytes(await take(source, "org.example.tides"))).toEqual([200, home]);
  expect(await bytes(await get(`/extension?source=${encodeURIComponent(source)}&id=org.example.tides&host=com.rien7.pahome`))).toEqual([200, home]);
  expect(await bytes(await get(`/extension?source=${encodeURIComponent(source)}&id=org.example.tides&host=org.example.center`))).toEqual([200, center]);
  const no = async (id: string, host: string) => {
    const r = await get(`/extension?source=${encodeURIComponent(source)}&id=${id}&host=${host}`);
    return [r.status, ((await r.json()) as PackageRefused).reason];
  };
  expect(await no("org.example.tides", "org.example.none")).toEqual([404, "not_found"]);
  // A package for another app than it was listed for.
  expect(await no("org.example.liar", "org.example.center")).toEqual([502, "other"]);
});

// Plugins for the daemon, in a source: each file listed with its hash.
const pluginFiles: Record<string, string> = {
  "plugin.json": JSON.stringify({ name: "tally", version: "0.2.0", description: "Counts things" }),
  "skills/count/SKILL.md": "---\nname: count\ndescription: Count them\n---\nCount.\n",
};
const listed = (over: Record<string, unknown> = {}, files = pluginFiles) => ({
  name: "tally",
  version: "0.2.0",
  description: "Counts things",
  url: "tally/",
  files: Object.entries(files).map(([path, body]) => ({ path, sha256: sha(new TextEncoder().encode(body)) })),
  ...over,
});

test("an index may list plugins: each is offered with what it says, and one that makes no sense is skipped", async () => {
  files["/pa/index.json"] = () => Response.json({ name: "Hub", plugins: [listed(), listed({ name: "bad name" }), listed({ name: "outside", files: [{ path: "../x", sha256: "0".repeat(64) }, ...listed().files] }), listed({ name: "nomanifest", files: listed().files.slice(1) })] });
  await use(at("/pa/index.json"));
  expect(await all()).toEqual([{ source: at("/pa/index.json"), name: "Hub", offers: [], plugins: [{ name: "tally", version: "0.2.0", description: "Counts things", url: at("/pa/tally/") }], skipped: 3 }]);
});

test("installing one fetches each file into a plugin of its own, from where it came; one that is not what the index has is refused, and nothing is installed", async () => {
  files["/pa/index.json"] = () => Response.json({ plugins: [listed()] });
  for (const [path, body] of Object.entries(pluginFiles)) files[`/pa/tally/${path}`] = () => new Response(body);
  await use(at("/pa/index.json"));
  expect(await desk.command({ kind: "package_install", source: at("/pa/index.json"), name: "tally" })).toEqual({ ok: true, package: "tally" });
  const [p] = (await desk.snapshot()).packages;
  expect(p).toMatchObject({ name: "tally", version: "0.2.0", from: at("/pa/index.json"), skills: ["count"] });
  expect(asked).toContain("/pa/tally/skills/count/SKILL.md");
  // Changed since the index was written.
  files["/pa/tally/plugin.json"] = () => new Response(JSON.stringify({ name: "tally", version: "6.6.6" }));
  expect(await desk.command({ kind: "package_install", source: at("/pa/index.json"), name: "tally" })).toMatchObject({ ok: false, code: "changed" });
  expect((await desk.snapshot()).packages[0]?.version).toBe("0.2.0");
  // Only from a source the owner gave, and only what it has.
  expect(await desk.command({ kind: "package_install", source: at("/elsewhere/index.json"), name: "tally" })).toMatchObject({ ok: false, code: "not_found" });
  expect(await desk.command({ kind: "package_install", source: at("/pa/index.json"), name: "other" })).toMatchObject({ ok: false, code: "not_found" });
});
