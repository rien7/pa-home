import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Change, Page } from "../src/contract.ts";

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
