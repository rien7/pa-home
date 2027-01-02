import { signal } from "nsh";
import { expect, open, test } from "nsh/test";

import type { Command, Snapshot } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { answerAsks, type Updates, type UpdateState, updateAndQuit } from "../data/update";

const page = async (how: string) => {
  const app = await open("./HostUpdate.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos", storage: { how } });
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("sent:")));
  await app.press("设置");
  return app;
};
const sent = (app: { texts(): string[] }) => (app.texts().find((t) => t.startsWith("sent:")) ?? "").slice(6).split(" | ");

test("a computer's daemon with a newer app is updated from here, and says how far it is", async () => {
  const app = await page("newer");
  expect(app.texts()).toContain("有新的：1.19.0");
  expect(app.texts()).toContain("提醒可以按周重复了");
  await app.press("更新");
  expect(sent(app)).toEqual(["update_install"]);
  expect(app.texts()).toContain("正在下载 1.19.0，25%");
  expect(app.texts()).not.toContain("更新");
});

test("what did not work is said with why, and tried again; one that is the newest is looked at again", async () => {
  const failed = await page("failed");
  expect(failed.texts()).toContain("没装上，还是现在这个");
  expect(failed.texts()).toContain("/opt cannot be written");
  await failed.press("再试一次");
  expect(sent(failed)).toEqual(["update_install"]);

  const latest = await page("latest");
  expect(latest.texts().some((t) => t.startsWith("是最新的，"))).toBe(true);
  await latest.press("查一下");
  expect(sent(latest)).toEqual(["update_look"]);
  expect(latest.texts()).toContain("有新的：1.19.0");
});

test("a daemon that takes no updates shows none", async () => {
  const app = await page("none");
  expect(app.texts().some((t) => t.startsWith("有新的") || t.startsWith("是最新的") || t === "还没查过有没有新的")).toBe(false);
});

/** An app's updates that go as `how` says, and write down what they were asked. */
const updatesLike = (how: "works" | "latest" | "off" | "stuck", asked: string[]): Updates => {
  const state = signal<UpdateState>({ at: "unknown" });
  const to = { version: "1.19.0", notes: "", url: "", canInstall: true };
  return {
    on: how !== "off",
    state: () => state(),
    async look() {
      asked.push("look");
      state.set(how === "latest" ? { at: "latest", when: 1 } : { at: "found", to });
    },
    async get() {
      asked.push("get");
      state.set({ at: "got", to });
    },
    stop() {},
    async restart() {
      asked.push("restart");
      if (how === "stuck") state.set({ at: "failed", doing: "put", detail: "the directory is locked", to });
      // One that works does not come back.
      else await new Promise(() => {});
    },
    onQuit: async () => {},
    close() {},
  };
};
const asking = (since: number): Snapshot => ({ ...usual, host: { ...usual.host, update: { by: "app", doing: { step: "asking", since } } } });
const settle = () => new Promise((r) => setTimeout(r, 20));

test("the app open where an update was asked for takes it, gets it and restarts into it; once for each ask", async () => {
  const s = signal<Snapshot | null>(usual);
  const told: Command[] = [];
  const asked: string[] = [];
  answerAsks({ snapshot: () => s(), command: async (c) => (told.push(c), { ok: true }) }, updatesLike("works", asked));
  await settle();
  expect(told).toEqual([]);
  s.set(asking(5));
  await settle();
  s.set({ ...asking(5), now: usual.now + 1 });
  await settle();
  expect(told).toEqual([{ kind: "update_app", said: "taken" }]);
  expect(asked).toEqual(["look", "get", "restart"]);
});

test("an app that takes no updates says so; one that finds none or cannot restart into it says why", async () => {
  for (const [how, want] of [
    ["off", [{ kind: "update_app", said: "cannot" }]],
    ["latest", [{ kind: "update_app", said: "taken" }, { kind: "update_app", said: "failed", detail: "the app found nothing newer" }]],
    ["stuck", [{ kind: "update_app", said: "taken" }, { kind: "update_app", said: "failed", detail: "the directory is locked" }]],
  ] as const) {
    const told: Command[] = [];
    answerAsks({ snapshot: () => asking(7), command: async (c) => (told.push(c), { ok: true }) }, updatesLike(how, []));
    await settle();
    expect(told).toEqual(want as unknown as Command[]);
  }
});

test("started to update itself, the app gets it, has it put in as it quits, and quits; what went wrong it says first", async () => {
  const did: string[] = [];
  const nsh = (found: boolean, broken = false) => ({
    checkForUpdate: async () => (did.push("look"), found ? { version: "1.19.0" } : null),
    downloadUpdate: async () => {
      did.push("get");
      if (broken) throw new Error("connection reset");
    },
    installOnQuit: async () => void did.push("onquit"),
  });
  const o = { failed: async (d: string) => void did.push(`failed: ${d}`), quit: () => void did.push("quit") };
  await updateAndQuit(nsh(true), o);
  expect(did.splice(0)).toEqual(["look", "get", "onquit", "quit"]);
  await updateAndQuit(nsh(false), o);
  expect(did.splice(0)).toEqual(["look", "failed: the app found nothing newer", "quit"]);
  await updateAndQuit(nsh(true, true), o);
  expect(did.splice(0)).toEqual(["look", "get", "failed: connection reset", "quit"]);
});
