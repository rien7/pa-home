import { expect, open, test } from "nsh/test";
import { viaSettings } from "./ways";

import { LOOK_SINCE } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { SELF_WORD } from "../data/words";
import { blankDraft, lookWith } from "../screens/AgentForm";

/** Who a new one is when it starts from nothing and nobody changed it. */
const START = ` self ${JSON.stringify(SELF_WORD.start)}`;

const desktop = { clock: {}, width: 1280, height: 1200, platform: "macos" as const };
type App = { texts(): string[] };
const sent = (app: App) => (app.texts().find((t) => t.startsWith("sent:")) ?? "").slice(6);
const last = (app: App) => sent(app).split(" | ").at(-1);

/** From nothing to a first agent called 工作 PA. */
const first = async () => {
  const app = await open("./Agents.app.tsx", desktop);
  await app.type("怎么称呼你", "小林");
  await app.press("就这样");
  await app.press("安装 >> nth=0");
  await app.press("开始安装");
  await app.type("名字", "工作 PA");
  await app.press("建好它");
  return app;
};

test("the first run: what to call you, a runtime, the first agent, then its chat", async () => {
  const app = await open("./Agents.app.tsx", desktop);
  expect(app.texts()).toContain("从这里开始");
  expect(app.texts()).toContain("前面两件做完就能建");
  await app.press("就这样");
  expect(app.texts()).toContain("写个称呼，之后随时能改");
  await app.type("怎么称呼你", "小林");
  await app.press("就这样");
  expect(sent(app)).toBe("owner_update 小林");
  await app.press("安装 >> nth=0");
  await app.press("开始安装");
  expect(app.texts()).toContain("Claude Code、Pi");
  await app.press("建好它");
  expect(app.texts()).toContain("起个名字，最多 40 个字");
  await app.type("名字", "工作 PA");
  await app.press("Sonnet");
  await app.type("工作目录", "~/nowhere");
  await app.press("建好它");
  expect(app.texts()).toContain("要一个 agent 所在的电脑上已经有的目录，从 / 或 ~ 写起");
  await app.clear("工作目录");
  await app.type("工作目录", "~/work");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"工作 PA","tone":"blue","look":{"top":"antenna"},"runtime":"claude","model":"sonnet","cwd":"~/work"}' + START);
  // Its chat is open, to say the first thing.
  await app.type("消息", "你好");
  await app.press("发送");
  expect(last(app)).toBe("text new 你好");
});

test("settings: what is there is filled in; changed elsewhere meanwhile, a second save goes through", async () => {
  const app = await first();
  await viaSettings(app, "工作 PA", "运行时与模型");
  expect(app.texts()).toContain("工作 PA 的设置");
  await app.clear("名字");
  await app.type("名字", "办公 PA");
  await app.press("保存");
  expect(app.texts()).toContain("它的设置刚在别处改过。再按一次保存，就按这里填的来");
  await app.press("保存");
  expect(last(app)).toBe('agent_update new v2 {"name":"办公 PA","tone":"blue","look":{"top":"antenna"},"runtime":"claude"}');
  expect(app.texts()).toContain("办公 PA");
});

test("its face: a tone and parts, each part one at a time; back at its first, a part is none", async () => {
  const app = await first();
  await viaSettings(app, "工作 PA", "运行时与模型");
  await app.press("青");
  await app.press("幽灵");
  await app.press("耳朵");
  await app.press("跳一下");
  await app.press("竖条");
  await app.press("保存");
  await app.press("保存");
  expect(last(app)).toBe('agent_update new v2 {"name":"工作 PA","tone":"teal","look":{"top":"ears","shape":"ghost","move":"hop"},"runtime":"claude"}');
});

test("a new one has the tone and the part on top that fewest have; an older daemon is offered neither parts nor the later tones", () => {
  const all = [{ ...usual.agents[0]!, tone: "blue" as const, look: { top: "antenna" as const } }, { ...usual.agents[1]!, tone: "green" as const }];
  expect(blankDraft({ ...usual, agents: all }).spec).toMatchObject({ tone: "violet", look: { top: "ears" } });
  const old = blankDraft({ ...usual, protocol: LOOK_SINCE - 1, agents: [...all, { ...usual.agents[1]!, id: "x", tone: "violet" as const }] }).spec;
  expect(old.look).toBe(undefined);
  expect(["blue", "green", "violet"]).toContain(old.tone);
  expect(lookWith({ top: "ears" }, "top", "none")).toBe(undefined);
  expect(lookWith({ top: "ears" }, "eyes", "dot")).toEqual({ top: "ears", eyes: "dot" });
});

test("pausing goes at once and comes back; removing is held, and can be undone", async () => {
  const app = await first();
  // What is done to it as a whole is at the end of its settings.
  await app.press("工作 PA >> nth=0");
  await app.press("工作 PA · 设置");
  await app.press("暂停");
  expect(last(app)).toBe("agent_pause new");
  await app.press("继续");
  expect(last(app)).toBe("agent_resume new");
  await app.press("移除");
  // Held wherever you go meanwhile.
  await app.press("联系人 >> nth=0");
  await app.wait(1000);
  await app.press("撤回");
  await app.wait(6000);
  expect(last(app)).toBe("agent_resume new");
  await app.press("工作 PA >> nth=0");
  await app.press("工作 PA · 设置");
  await app.press("移除");
  await app.wait(5200);
  expect(last(app)).toBe("agent_remove new");
  expect(app.texts()).toContain("移除了「工作 PA」。7 天内能在「新 agent」那里拿回来");
  await app.press("拿回来");
  expect(last(app)).toBe("agent_restore new");
});

test("a runtime that does not work leads to its fix, and what was filled in is still there after", async () => {
  const app = await first();
  await app.press("新 agent");
  await app.type("名字", "生活 PA");
  await app.press("去登录");
  expect(app.texts()).toContain("0.162.1 · 没登录 · 有新版 0.163.0");
  await app.press("接着建 agent");
  await app.press("Pi");
  // Many models: one is found by its name.
  await app.type("找一个模型", "model-17");
  await app.press("lab/model-17");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"生活 PA","tone":"green","look":{"top":"ears"},"runtime":"pi","model":"lab/model-17"}' + START);
});

test("how hard it thinks and how fast it answers are the model's to offer; another model lets go of what it does not take", async () => {
  const app = await open("./Agents.app.tsx", desktop);
  await app.type("怎么称呼你", "小林");
  await app.press("就这样");
  await app.press("安装 >> nth=0");
  await app.press("开始安装");
  await app.type("名字", "工作 PA");
  // The runtime's default model: what every model takes.
  expect(app.texts()).toContain("思考强度");
  expect(app.texts()).not.toContain("很高");
  expect(app.texts()).not.toContain("速度");
  await app.press("Opus");
  await app.press("很高");
  await app.press("快速");
  expect(app.texts()).toContain("回得更快，额度也用得更快");
  // Haiku thinks no harder than 高, and has no fast tier.
  await app.press("Haiku");
  expect(app.texts()).not.toContain("很高");
  expect(app.texts()).not.toContain("速度");
  await app.press("高");
  await app.press("建好它");
  expect(last(app)).toBe('agent_create {"name":"工作 PA","tone":"blue","look":{"top":"antenna"},"runtime":"claude","model":"haiku","effort":"high"}' + START);
});

test("a model that has no levels of thinking asks for none", async () => {
  const app = await first();
  await app.press("新 agent");
  await app.type("名字", "生活 PA");
  await app.press("Pi");
  expect(app.texts()).toContain("模型");
  expect(app.texts()).not.toContain("思考强度");
});
