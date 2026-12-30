import { afterEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ffmpegPcm } from "../src/lark-cli.ts";
import { fakeLark, LARK_APP } from "./messengers.ts";
import { makePlace } from "./place.ts";
import { up } from "./up.ts";

const gone: (() => unknown)[] = [];
afterEach(() => {
  for (const f of gone.splice(0)) f();
});

test("an agent with a Feishu app is told how to use lark-cli, and its sessions are that app; one without is told nothing", async () => {
  const lk = fakeLark();
  gone.push(() => lk.close());
  const u = await up(makePlace(), [], { servers: { lark: { baseUrl: lk.url, transcribe: null } } });
  expect(await u.send({ kind: "lark_connect", agent: "work", ...LARK_APP, region: "feishu" })).toEqual({ ok: true });
  const work = await u.turn(undefined, "work");
  const given = work.system + work.input;
  for (const said of ["## Feishu", "lark-cli skills read lark-shared", "--as user", "Never run `lark-cli event`"]) expect(given).toContain(said);
  expect(JSON.parse(work.system).env).toMatchObject({ LARKSUITE_CLI_APP_ID: LARK_APP.appId, LARKSUITE_CLI_APP_SECRET: LARK_APP.appSecret, LARKSUITE_CLI_BRAND: "feishu", CONVERSATION: expect.any(String) });
  const life = await u.turn(undefined, "life");
  expect(life.system + life.input).not.toContain("lark-cli");
  expect(JSON.parse(life.system).env).not.toHaveProperty("LARKSUITE_CLI_APP_ID");
});

test("a voice message is made PCM by ffmpeg where there is one; what it cannot is nothing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pa-ffmpeg-"));
  gone.push(() => rmSync(dir, { recursive: true, force: true }));
  const bin = (name: string, body: string) => {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${body}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  // A stand-in that writes out what it is given, and the arguments it was given.
  const args = join(dir, "args");
  const pcm = ffmpegPcm(bin("ok", `echo "$@" > ${args}; cat`));
  expect(await pcm?.({ bytes: new Uint8Array([1, 2, 3]), mediaType: "audio/opus" })).toEqual(new Uint8Array([1, 2, 3]));
  expect(await Bun.file(args).text()).toContain("-f s16le -ac 1 -ar 16000 pipe:1");
  expect(await ffmpegPcm(bin("fails", "cat > /dev/null; exit 1"))?.({ bytes: new Uint8Array([1]) })).toBeNull();
  expect(await ffmpegPcm(bin("hangs", "exec sleep 5"), 50)?.({ bytes: new Uint8Array([1]) })).toBeNull();
  expect(ffmpegPcm(null)).toBeNull();
});
