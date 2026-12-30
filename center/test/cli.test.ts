import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cli } from "../src/cli.ts";
import type { Change, Page } from "../src/contract.ts";
import { LIMITS, openStore } from "../src/store.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pa-center-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const src = `${import.meta.dir}/../src`;
const start = (file: string, words: string[] = []) => Bun.spawn(["bun", join(src, file), ...words], { env: { PATH: process.env.PATH!, DATABASE_PATH: join(dir, "center.db"), PORT: "0", HOST: "127.0.0.1" }, cwd: dir, stdout: "pipe", stderr: "pipe" });
const run = async (...words: string[]) => {
  const p = start("cli.ts", words);
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code, token: /pac_[\w-]{43}/.exec(out)?.[0] };
};

test("a tenant and its principals are made at the command line, and a token is kept only as its hash", async () => {
  expect(await run()).toMatchObject({ code: 2, err: expect.stringContaining("principal:create") });
  // Asked nothing, it made nothing.
  expect(readdirSync(dir)).toEqual([]);
  const relay = ["principal:create", "--kind", "service", "--name", "relay", "--scopes", "relay:check"];
  expect(await run(...relay)).toMatchObject({ code: 2, err: expect.stringContaining("no tenant yet") });
  expect((await run("init")).code).toBe(2);
  const owner = await run("init", "--name", "me");
  expect([owner.code, !!owner.token]).toEqual([0, true]);
  expect(await run("init", "--name", "again")).toMatchObject({ code: 2, err: expect.stringContaining("already") });

  // The core may be running meanwhile.
  const core = start("main.ts");
  const { value } = await core.stdout.getReader().read();
  const url = `http://127.0.0.1:${/on port (\d+)/.exec(new TextDecoder().decode(value))![1]}`;
  const made = await run(...relay);
  expect(made.code).toBe(0);
  expect(await run("principal:create", "--kind", "daemon", "--name", "home", "--scopes", "relay:check")).toMatchObject({ code: 2, err: expect.stringContaining("relay:open") });
  expect((await run("principal:create", "--kind", "daemon", "--name", "home")).code).toBe(2);
  expect((await run("principal:create", "--kind", "other", "--name", "home", "--scopes", "*")).code).toBe(2);
  expect((await run("init", "--nome", "me")).code).toBe(2);

  const changes = (token: string) => fetch(`${url}/v1/changes`, { headers: { authorization: `Bearer ${token}` } });
  expect((await (await changes(owner.token!)).json()) as Page<Change>).toEqual({ items: [], nextCursor: null });
  expect((await changes(made.token!)).status).toBe(403);
  for (const f of readdirSync(dir)) {
    const kept = readFileSync(join(dir, f)).toString("latin1");
    expect([kept.includes(owner.token!), kept.includes(made.token!)]).toEqual([false, false]);
  }
  core.kill("SIGTERM");
  expect(await core.exited).toBe(0);
}, 30_000);

/** The commands on one database, without a process for each. */
function desk() {
  const store = openStore(":memory:");
  return {
    store,
    run(...words: string[]) {
      const [out, err]: string[][] = [[], []];
      const code = cli(words, store, (l) => out!.push(l), (l) => err!.push(l), 1000);
      return { code, out: out!.join("\n"), err: err!.join("\n") };
    },
  };
}
const CHANNEL = "a".repeat(22);

test("a revoked principal's token is nobody's, and its channel is still its own until it is released", () => {
  const { store, run } = desk();
  run("init", "--name", "me");
  const made = run("principal:create", "--kind", "daemon", "--name", "home", "--scopes", "relay:open").out;
  const [id, token] = [/\((\S+)\)/.exec(made)![1]!, /pac_\S+/.exec(made)![0]];
  const { tenant } = store.byToken(token)!;
  store.claim(tenant, CHANNEL, id, 1000);
  store.setTarget({ tenant, channel: CHANNEL, device: 1, via: "ntfy", address: "https://ntfy.example.com/synthetic", text: "{count}" }, 1000);
  const wake = store.addWake(tenant, CHANNEL, 1, 1000);
  // It says which there are: an id was only shown when it was made.
  expect(run("principal:revoke", "--id", "x")).toMatchObject({ code: 2, err: expect.stringContaining(`${id}  daemon home`) });
  expect(run("principal:revoke", "--id", id)).toMatchObject({ code: 0, out: `daemon home (${id}) is revoked` });
  expect(store.byToken(token)).toBeNull();
  expect(store.channel(tenant, CHANNEL)?.principal).toBe(id);
  expect(run("principal:revoke", "--id", id)).toMatchObject({ code: 0, out: expect.stringContaining("before") });

  // Nor is a channel's number shown anywhere else.
  expect(run("channel:release")).toMatchObject({ code: 2, err: expect.stringContaining(`${CHANNEL}  home`) });
  expect(run("channel:release", "--channel", CHANNEL).code).toBe(0);
  expect(store.channel(tenant, CHANNEL)).toBeNull();
  expect(store.changes(tenant, 0, 10).items).toMatchObject([{ uri: `relay.channel/${CHANNEL}`, op: "delete" }, { uri: `push.wake/${wake.id}`, op: "delete" }]);
  // Whoever has it next does not get to know where it woke somebody.
  expect([store.targets(tenant, CHANNEL), store.wakes(tenant, 0, 10).items]).toEqual([[], []]);
  expect(run("channel:release", "--channel", CHANNEL)).toMatchObject({ code: 2, err: expect.stringContaining("none is claimed") });
  expect(store.claim(tenant, CHANNEL, store.principals(tenant)[0]!.id, 2000)).toBe(true);
  store.close();
});

test("of a tenant's limits only those given change", () => {
  const { store, run } = desk();
  expect(run("tenant:limits", "--daemons", "3")).toMatchObject({ code: 2, err: expect.stringContaining("no tenant yet") });
  run("init", "--name", "me");
  const limits = () => store.tenants()[0]!.limits;
  expect(run("tenant:limits", "--daemons", "3", "--per-minute", "60")).toMatchObject({ code: 0, out: `daemons 3, apps ${LIMITS.apps}, waiting ${LIMITS.waiting}, per-minute 60` });
  expect(limits()).toEqual({ ...LIMITS, daemons: 3, perMinute: 60 });
  run("tenant:limits", "--apps", "2", "--waiting", "1000000");
  expect(limits()).toEqual({ daemons: 3, apps: 2, waiting: 1_000_000, perMinute: 60 });
  for (const n of ["0", "-1", "1.5", "many", ""]) expect(run("tenant:limits", `--apps=${n}`)).toMatchObject({ code: 2, err: expect.stringContaining("--apps") });
  expect(run("tenant:limits").code).toBe(0);
  expect(limits().apps).toBe(2);
  store.close();
});
