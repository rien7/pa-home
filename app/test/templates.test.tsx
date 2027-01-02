import { expect, open, test } from "nsh/test";
import { viaSettings } from "./ways";

import { SELF_WORD } from "../data/words";

/** Who a new one is when it starts from nothing and nobody changed it. */
const START = ` self ${JSON.stringify(SELF_WORD.start)}`;

const page = () => open("./Templates.app.tsx", { clock: {}, width: 1280, height: 2200, platform: "macos" });
type App = Awaited<ReturnType<typeof page>>;
const last = (app: App) => (app.texts().find((t) => t.startsWith("sent:")) ?? "").slice(6).split(" | ").at(-1);
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));

test("a new agent from a template has its settings, and brings its notes and plugins unless told not to", async () => {
  const app = await page();
  await app.press("新 agent");
  await app.type("名字", "论文 PA");
  await app.press("查资料的");
  expect(has(app, "6 条，照现在的样子抄一份")).toBe(true);
  await app.press("带上插件");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"论文 PA","tone":"violet","look":{"top":"ears"},"runtime":"claude","maxWorkers":4,"model":"sonnet"} from {"template":"1","memory":true,"plugins":false}');
});

test("one that has nothing to bring asks nothing; back to a blank one, what was the other's is gone and the name stays", async () => {
  const app = await page();
  await app.press("新 agent");
  await app.type("名字", "论文 PA");
  await app.press("空手的");
  expect(app.texts()).not.toContain("带上记忆");
  expect(app.texts()).not.toContain("带上插件");
  await app.press("从头开始");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"论文 PA","tone":"violet","look":{"top":"ears"},"runtime":"claude"}' + START);
});

test("from an agent's settings: another like it, or a template of it", async () => {
  const app = await page();
  // 存为模板 in its settings leads to the form, where the template is named.
  await app.press("工作 PA");
  await app.press("工作 PA · 设置");
  await app.press("存为模板");
  await app.press("存下");
  expect(app.texts()).toContain("给模板起个名字");
  await app.type("模板的名字", "查资料的");
  await app.press("存下");
  expect(app.texts()).toContain("已经有一个叫这个的模板");
  await app.clear("模板的名字");
  await app.type("模板的名字", "办公的");
  await app.press("存下");
  expect(last(app)).toBe("template_save work 办公的");
  expect(has(app, "存好了。建新 agent 时能照着「办公的」来")).toBe(true);
  await app.press("照着它建一个");
  expect(app.texts()).toContain("新 agent");
  await app.type("名字", "二号");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"二号","tone":"violet","look":{"top":"ears"},"runtime":"claude","model":"opus","effort":"xhigh","serviceTier":"fast"} from {"agent":"work","memory":true,"plugins":true}');
});

test("what it was to be like is gone by now: said, and what was filled in stays", async () => {
  const app = await page();
  await app.press("新 agent");
  await app.press("生活 PA >> nth=1");
  await app.type("名字", "三号");
  await app.press("建好它");
  expect(has(app, "照着的那个已经不在了")).toBe(true);
  expect(app.texts()).toContain("新 agent");
});

test("a template goes after a while, unless taken back", async () => {
  const app = await page();
  await app.press("新 agent");
  await app.press("删掉 >> nth=0");
  await app.press("撤回");
  await app.wait(5500);
  expect(last(app)).toBe("none");
  await app.press("删掉 >> nth=0");
  await app.wait(5500);
  expect(last(app)).toBe("template_remove 1");
  expect(has(app, "删掉了模板「查资料的」")).toBe(true);
});

test("who a new one is: from nothing, what is written there goes with it; from another, it comes along", async () => {
  const app = await page();
  await app.press("新 agent");
  await app.type("名字", "论文 PA");
  expect(app.texts()).toContain(SELF_WORD.field);
  expect(app.texts()).toContain(SELF_WORD.hint);
  // From a template the field is not there: its own comes along.
  await app.press("查资料的");
  expect(app.texts()).not.toContain(SELF_WORD.field);
  expect(has(app, SELF_WORD.carried)).toBe(true);
  await app.press("从头开始");
  await app.clear("它是谁");
  await app.type("它是谁", "- 叫我老板，说话太长就分段");
  await app.press("建好它");
  expect(has(app, SELF_WORD.long)).toBe(true);
  await app.clear("它是谁");
  await app.type("它是谁", "- 叫我老板");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"论文 PA","tone":"violet","look":{"top":"ears"},"runtime":"claude"} self "- 叫我老板"');
});

test("nothing written of who it is, nothing is sent of it", async () => {
  const app = await page();
  await app.press("新 agent");
  await app.type("名字", "论文 PA");
  await app.clear("它是谁");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"论文 PA","tone":"violet","look":{"top":"ears"},"runtime":"claude"}');
});

test("a daemon from before who an agent is was kept: no card of it among the notes, no field, nothing sent", async () => {
  const app = await open("./OldDaemon.app.tsx", { clock: {}, width: 1280, height: 2200, platform: "macos" });
  await viaSettings(app, "工作 PA", "记忆");
  expect(app.texts()).toContain("说话简短，先给结论，不用感叹号");
  expect(app.texts()).not.toContain(SELF_WORD.about);
  await app.press("新 agent");
  await app.type("名字", "论文 PA");
  expect(app.texts()).not.toContain(SELF_WORD.field);
  await app.press("查资料的");
  expect(has(app, SELF_WORD.carried)).toBe(false);
  await app.press("从头开始");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"论文 PA","tone":"violet","runtime":"claude"}');
});
