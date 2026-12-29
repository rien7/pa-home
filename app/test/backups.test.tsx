import { expect, open, test } from "nsh/test";

const page = async () => {
  const app = await open("./Backups.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos" });
  await app.press("设置");
  await app.press("备份");
  await app.waitFor("text:昨天 03:10 · 48.3 MB · 自动的");
  return app;
};
const sent = (app: Awaited<ReturnType<typeof page>>) => app.texts().find((t) => t.startsWith("sent: "));

test("backed up now, and by itself with so many kept", async () => {
  const app = await page();
  await app.press("现在备份");
  await app.waitFor("text:正在备份");
  await app.press("每周");
  await app.waitFor("text:自动的留几份");
  await app.press("14 份");
  expect(sent(app)).toBe('sent: backup_make | settings_update {"backup":{"every":"week","keep":7}} | settings_update {"backup":{"every":"week","keep":14}}');
});

test("everything or one agent goes back, five seconds later; taken back before, nothing is sent", async () => {
  const app = await page();
  await app.press("打开 >> nth=0");
  await app.press("全部恢复");
  await app.waitFor("text:5 秒后恢复全部，连项目、你的名字和设置到昨天 03:10 的样子");
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: none");
  await app.press("只恢复它 >> nth=1");
  await app.wait(5200);
  await app.waitFor("text:恢复了「生活 PA」。换下来的样子也存着，在「日志 · 你做的」里能撤销");
  expect(sent(app)).toBe("sent: backup_restore /home/owner/.pa-home/backups/pa-home-20261227-191000-auto.tar life");
});

test("a project that was replaced goes back like an agent", async () => {
  const app = await page();
  expect(app.texts()).toContain("项目「国庆去云南」");
  await app.press("打开 >> nth=3");
  await app.press("恢复它");
  await app.waitFor("text:5 秒后恢复项目「国庆去云南」到12 月 20 日 21:00 的样子");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: backup_restore /home/owner/.pa-home/exports/p-trip-20261220-130000.tar.gz");
});

test("a place that is taken is said; a file from elsewhere is looked into first", async () => {
  const app = await page();
  await app.press("打开 >> nth=4");
  await app.press("恢复它");
  await app.wait(5200);
  await app.waitFor("text:没恢复成：这里另有一个 agent 占着它的位置，先移除那个");
  await app.type("备份文件的路径", "/nowhere.tar");
  await app.press("看看里面");
  await app.waitFor("text:那里没有备份，或者不是这里做的。要写 daemon 那台电脑上的完整路径");
  await app.clear("备份文件的路径");
  await app.type("备份文件的路径", "/home/owner/.pa-home/exports/life-20261221-120000.tar.gz");
  await app.press("看看里面");
  await app.wait(50);
  expect(app.texts().filter((t) => t === "12 月 21 日 20:00 · 6.1 MB")).toHaveLength(2);
});

test("keeping less is held, keeping more is not; one agent is exported to a file", async () => {
  const app = await page();
  await app.press("半年");
  await app.waitFor("text:5 秒后清掉半年以前的对话");
  expect(sent(app)).toBe("sent: none");
  await app.wait(5200);
  expect(sent(app)).toBe('sent: settings_update {"keepMessages":180}');
  await app.press("一直留着 >> nth=0");
  await app.wait(20);
  expect(sent(app)).toContain('{"keepMessages":null}');
  await app.press("导出 >> nth=1");
  await app.waitFor("text:拷贝");
  expect(app.texts()).toContain("/home/owner/.pa-home/exports/life-1.tar.gz");
});
