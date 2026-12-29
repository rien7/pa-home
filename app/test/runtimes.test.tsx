import { expect, open, test } from "nsh/test";

const desktop = { clock: {}, width: 1280, height: 900, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const page = async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("运行时");
  return app;
};

test("runtimes: what is installed, who is signed in, what is newer", async () => {
  const app = await page();
  expect(app.texts()).toContain("2.1.296 · owner@example.com（max）");
  expect(app.texts()).toContain("0.162.1 · 没登录 · 有新版 0.163.0");
  await app.press("登录");
  await app.press("升级到 0.163.0");
  await app.press("重新检查");
  expect(sent(app)).toBe("sent: runtime_login codex | runtime_upgrade codex | runtime_check");
});

test("an install shows what it runs before it runs, for the release picked", async () => {
  const app = await page();
  await app.press("安装 >> nth=0");
  expect(app.texts()).toContain("curl -fsSL https://example.com/opencode/install.sh | sh");
  expect(sent(app)).toBe("sent: none");
  await app.press("v2");
  await app.press("开始安装");
  expect(sent(app)).toBe("sent: runtime_install opencode v2");
  expect(app.texts()).not.toContain("开始安装");
});

test("signing out is held, and can be taken back", async () => {
  const app = await page();
  await app.press("退出登录");
  await app.wait(2000);
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: none");
  await app.press("退出登录");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: runtime_logout claude");
});

test("an agent that cannot run leads to its runtime's install", async () => {
  const app = await open("./Runtimes.app.tsx", desktop);
  await app.press("去安装");
  expect(app.texts()).toContain("curl -fsSL https://example.com/claude/install.sh | sh");
  await app.press("开始安装");
  expect(sent(app)).toBe("sent: runtime_install claude");
});

test("a sign-in opens its page, shows its code and takes what it asks for", async () => {
  const app = await open("./Runtimes.app.tsx", desktop);
  await app.press("运行时");
  expect(app.texts()).toContain("ABCD-1234");
  await app.press("打开登录页");
  expect(app.openedUrls()).toEqual(["https://example.com/device"]);
  await app.type("Paste your API key", "key-1");
  await app.press("继续");
  expect(sent(app)).toBe("sent: runtime_reply grok 3 key-1");
  await app.press("停下 >> nth=0");
  expect(sent(app)).toContain("runtime_cancel codex");
});

test("a page that will not open gives its address", async () => {
  const app = await open("./Runtimes.app.tsx", desktop);
  await app.failOpenUrls("https://example.com/*");
  await app.press("运行时");
  await app.press("打开登录页");
  expect(app.texts()).toContain("https://example.com/device");
});
