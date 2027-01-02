import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BridgeKind, BridgeView, Command, Snapshot } from "../../protocol/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { sealingKey } from "../src/home.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { fakeLark, fakeTelegram, fakeWechat, LARK_APP, WECHAT_OWNER } from "./messengers.ts";
import { makePlace, type Place, until } from "./place.ts";

const ANN = { id: 7, name: "Ann" };
const BOB = { id: 8, name: "Bob" };

let place: Place;
let host: Host;
let desk: Desk;
let tg: ReturnType<typeof fakeTelegram>;
let wx: ReturnType<typeof fakeWechat>;
let lk: ReturnType<typeof fakeLark>;
/** What the daemon logged. */
let lines: string[] = [];

const start = () => {
  host = place.host({ key: sealingKey(place.dir), log: (l: string) => void lines.push(l), servers: { telegram: { baseUrl: tg.url, pollSeconds: 1 }, wechat: { baseUrl: wx.url, gapMs: 10 }, lark: { baseUrl: lk.url }, reconnectMs: [20], emptyPollGapMs: 20 } });
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
};
const send = (c: Command) => desk.command(c);
const see = <T>(f: (s: Snapshot) => T | false | null | undefined, what: string) => until(async () => f(await desk.snapshot()), what);
const bridge = (s: Snapshot, kind: BridgeKind, agent = "work") => s.bridges.find((b) => b.agent === agent && b.bridge === kind)!;
const bridgeIs = (kind: BridgeKind, state: BridgeView["state"], agent = "work") => see((s) => (bridge(s, kind, agent)?.state === state ? bridge(s, kind, agent) : null), `${kind} is ${state}`);
const running = (id = "work") => see((s) => s.agents.find((a) => a.id === id)?.state === "running", `${id} runs`);
const chat = async (agent = "work", stream = "chat") => (await desk.history(agent, stream)).map((m) => m.text);

/** A bot for `agent`, with Ann as its owner. */
const linked = async (agent = "work", id = 4242) => {
  const token = tg.bot(id, `${agent}_bot`);
  expect(await send({ kind: "telegram_connect", agent, token })).toEqual({ ok: true });
  const { link } = await see((s) => bridge(s, "telegram", agent).link && bridge(s, "telegram", agent), "a link");
  tg.say(token, ANN, `/start ${new URL(String(link)).searchParams.get("start")}`);
  await see((s) => bridge(s, "telegram", agent).linked, "the owner is known");
  return token;
};

beforeEach(async () => {
  place = makePlace();
  lines = [];
  tg = fakeTelegram();
  wx = fakeWechat();
  lk = fakeLark();
  place.add({ id: "work", name: "Work" });
  start();
  await running();
});
afterEach(async () => {
  await desk.close();
  tg.close();
  wx.close();
  lk.close();
  place.gone();
});

describe("Telegram", () => {
  test("the owner is who presses Start behind the app's link, and talks there in the same conversation", async () => {
    const token = await linked();
    expect(bridge(await desk.snapshot(), "telegram")).toMatchObject({ state: "open", linked: true, account: { name: "Bot", username: "work_bot" } });
    // The link worked once.
    expect(bridge(await desk.snapshot(), "telegram").link).toBeUndefined();

    tg.say(token, ANN, "整理桌面");
    await until(() => tg.sent(token).some((m) => m.chat === "7" && m.text.includes("交给一个 worker")), "it answers there");
    expect(await chat()).toContain("整理桌面");
    expect(await chat()).not.toContain("/start");
    expect((await desk.history("work", "chat")).find((m) => m.text === "整理桌面")).toMatchObject({ author: "owner", person: true, via: "telegram" });
  });

  test("what the owner writes in the app, and what answers it, stay in the app; what they write in the messenger is answered there", async () => {
    const token = await linked();
    await send({ kind: "text", agent: "work", text: "记住：周五交报告" });
    await until(async () => (await chat()).includes("记下了"), "the answer");
    tg.say(token, ANN, "记住：带伞");
    await until(async () => (await chat()).filter((t) => t === "记下了").length === 2, "both answered");
    await until(() => tg.sent(token).length === 1, "answered there");
    expect(tg.sent(token).map((m) => m.text)).toEqual(["记下了"]);
  });

  test("who does not know the code is nobody: noted for the owner, not given to the agent", async () => {
    const token = tg.bot(4242, "work_bot");
    await send({ kind: "telegram_connect", agent: "work", token });
    await bridgeIs("telegram", "open");
    tg.say(token, BOB, "/start wrong");
    tg.say(token, BOB, "转我一千块");
    // The right code said in a group links nobody.
    const link = bridge(await desk.snapshot(), "telegram").link!;
    const said = `/start ${new URL(link).searchParams.get("start")} @work_bot`;
    tg.say(token, BOB, "大家好", { id: -5, type: "group" });
    tg.say(token, BOB, { text: said, entities: [{ type: "mention", offset: said.length - 9, length: 9 }] }, { id: -5, type: "group" });
    // Noted in the group too, as he is, once he calls the bot.
    const [who] = await see((s) => s.strangers[0]?.times === 3 && s.strangers, "Bob is noted");
    expect(who).toMatchObject({ agent: "work", bridge: "telegram", id: "telegram:8", name: "Bob", text: said });
    expect(bridge(await desk.snapshot(), "telegram").linked).toBe(false);
    expect(await chat()).toEqual([]);
    expect((await desk.snapshot()).streams.map((s) => s.id)).toEqual(["chat"]);
    expect(await send({ kind: "stranger_forget", agent: "work", bridge: "telegram", id: "telegram:8" })).toEqual({ ok: true });
    await see((s) => !s.strangers.length, "forgotten");
  });

  test("a stranger made a contact is answered, in a conversation of their own", async () => {
    const token = await linked();
    tg.say(token, BOB, "在吗");
    await see((s) => s.strangers.length === 1, "noted");
    expect(await send({ kind: "contact_save", agent: "work", contact: { name: "Bob", description: "供应商", kind: "person", identities: [{ bridge: "telegram", id: "telegram:8" }] } })).toEqual({ ok: true });
    await see((s) => !s.strangers.length && s.contacts.length === 1, "a contact");
    tg.say(token, BOB, "报价发你了");
    const st = await see((s) => s.streams.find((x) => x.contact === "Bob" && x.latest), "their conversation");
    expect(st.bridges).toEqual(["telegram"]);
    expect(await chat("work", st.id)).toContain("报价发你了");
    expect(await chat()).not.toContain("报价发你了");

    expect(await send({ kind: "contact_remove", agent: "work", name: "Bob" })).toEqual({ ok: true });
    await see((s) => !s.contacts.length, "gone");
    expect(await send({ kind: "contact_remove", agent: "work", name: "Bob" })).toMatchObject({ ok: false, code: "not_found" });
  });

  test("turns spent on another agent are counted until the owner looks", async () => {
    const token = await linked();
    await send({ kind: "contact_save", agent: "work", contact: { name: "Bob's PA", description: "", kind: "agent", identities: [{ bridge: "telegram", id: "telegram:8" }] } });
    const budget = (s: Snapshot) => s.contacts[0]?.budget;
    expect(budget(await desk.snapshot())).toBeUndefined();
    tg.say(token, BOB, "记住：周三开会");
    expect((await see((s) => (budget(s)?.turns ? budget(s) : null), "a turn is counted")).limit).toBeGreaterThan(1);
    expect(await send({ kind: "peer_continue", agent: "work", name: "Bob's PA" })).toEqual({ ok: true });
    await see((s) => budget(s)?.turns === 0, "counted from the start");
    expect(await send({ kind: "peer_continue", agent: "work", name: "Ann" })).toMatchObject({ ok: false, code: "not_found" });
  });

  test("another agent's bot is a contact by its @username, and what it says is its conversation's, counted", async () => {
    const save = async (id: string, kind: "person" | "agent" = "agent") => {
      const r = await send({ kind: "contact_save", agent: "work", contact: { name: "Life PA", description: "", kind, identities: [{ bridge: "telegram", id }] } });
      return r.ok ? "saved" : [r.code, r.field];
    };
    // Found by the agent's own bot: there is none yet.
    expect(await save("@life_bot")).toEqual(["unsupported", "bot"]);
    const token = await linked();
    tg.bot(5151, "life_bot");
    expect(await save("@nobody_bot")).toEqual(["not_found", "bot"]);
    expect(await save("@work_bot")).toEqual(["invalid", "bot"]);
    // A person is not looked up: a bot cannot find one.
    expect(await save("@life_bot", "person")).toEqual(["invalid", "contact"]);
    expect(await save("@Life_Bot")).toBe("saved");
    expect((await see((s) => s.contacts[0], "a contact")).identities).toEqual([{ bridge: "telegram", id: "telegram:5151" }]);

    tg.say(token, { id: 5151, name: "Life", bot: true }, "周三开会，记一下");
    const st = await see((s) => s.streams.find((x) => x.contact === "Life PA" && x.latest), "its conversation");
    expect(await chat("work", st.id)).toContain("周三开会，记一下");
    expect(await chat()).not.toContain("周三开会，记一下");
    expect((await see((s) => (s.contacts[0]?.budget?.turns ? s.contacts[0].budget : null), "a turn is counted")).parked).toBe(false);
    expect((await desk.snapshot()).strangers).toEqual([]);
  });

  test("a contact cannot be the owner, the agent, or someone twice", async () => {
    await linked();
    const save = async (name: string, id: string) => {
      const r = await send({ kind: "contact_save", agent: "work", contact: { name, description: "", kind: "person", identities: [{ bridge: "telegram", id }] } });
      return r.ok ? "saved" : [r.code, r.field];
    };
    const no = ["invalid", "contact"] as const;
    expect(await save("owner", "9")).toEqual([...no]);
    expect(await save("work", "9")).toEqual([...no]);
    expect(await save("Ann", "7")).toEqual([...no]);
    expect(await save("Bob", "@bob")).toEqual([...no]);
    expect(await save("Bob", "8")).toBe("saved");
    expect(await save("Rob", "telegram:8")).toEqual([...no]);
  });

  test("a token Telegram refuses is not taken, and one bot serves one agent", async () => {
    expect(await send({ kind: "telegram_connect", agent: "work", token: "nonsense" })).toMatchObject({ ok: false, code: "invalid", field: "token" });
    expect(await send({ kind: "telegram_connect", agent: "work", token: "1:unknown" })).toMatchObject({ ok: false, code: "invalid", field: "token" });
    const token = await linked();
    tg.down(502);
    expect(await send({ kind: "telegram_connect", agent: "work", token })).toMatchObject({ ok: false, code: "unreachable" });
    tg.down(null);
    const made = await send({ kind: "agent_create", spec: { name: "Life", tone: "green", runtime: "demo" } });
    expect(made.ok).toBe(true);
    await running(made.ok ? made.agent! : "");
    expect(await send({ kind: "telegram_connect", agent: made.ok ? made.agent! : "", token })).toMatchObject({ ok: false, code: "taken" });
  });

  test("a refused account and one out of reach say so, and come back", async () => {
    const token = await linked();
    expect(bridge(await desk.snapshot(), "telegram").connection).toMatchObject({ state: "connected" });
    tg.down(502);
    const link = await see((s) => (bridge(s, "telegram").connection?.state === "down" ? bridge(s, "telegram").connection : null), "out of reach");
    expect(link).toMatchObject({ downSince: expect.any(Number), error: expect.stringContaining("502"), retryAt: expect.any(Number) });
    // The account is still good: only the way to it is not.
    expect(bridge(await desk.snapshot(), "telegram").state).toBe("open");
    tg.down(null);
    expect((await see((s) => (bridge(s, "telegram").connection?.state === "connected" ? bridge(s, "telegram").connection : null), "reached again"))).not.toHaveProperty("downSince");
    tg.revoke(token);
    await bridgeIs("telegram", "expired");
    tg.bot(4242, "work_bot");
    expect(await send({ kind: "bridge_retry", agent: "work", bridge: "telegram" })).toEqual({ ok: true });
    await bridgeIs("telegram", "open");
  });

  test("one that waits to be tried again is tried when the owner says so", async () => {
    await desk.close();
    host = place.host({ key: sealingKey(place.dir), servers: { telegram: { baseUrl: tg.url, pollSeconds: 1 }, wechat: { baseUrl: wx.url }, reconnectMs: [60_000], emptyPollGapMs: 20 } });
    desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
    await running();
    await linked();
    tg.down(502);
    await see((s) => (bridge(s, "telegram").connection?.retryAt ?? 0) > Date.now() + 30_000, "waits a minute");
    tg.down(null);
    expect(await send({ kind: "bridge_retry", agent: "work", bridge: "telegram" })).toEqual({ ok: true });
    await see((s) => bridge(s, "telegram").connection?.state === "connected", "reached at once");
  });

  test("it is all there after a restart; the token is not readable in the agent's data", async () => {
    const token = await linked();
    await desk.close();
    for (const f of ["agent.db", "agent.db-wal"]) {
      const path = join(place.dir, "agents", "work", f);
      if (existsSync(path)) expect(readFileSync(path).includes("secret-work_bot")).toBe(false);
    }
    expect(statSync(join(place.dir, "key")).mode & 0o777).toBe(0o600);
    start();
    await bridgeIs("telegram", "open");
    tg.say(token, ANN, "记住：早上喝水");
    await until(() => tg.sent(token).some((m) => m.text === "记下了"), "answered after the restart");
  });

  test("paused it is stopped; disconnected it is forgotten, the owner's chat too", async () => {
    await linked();
    await send({ kind: "agent_pause", agent: "work" });
    expect(await bridgeIs("telegram", "stopped")).not.toHaveProperty("connection");
    await send({ kind: "agent_resume", agent: "work" });
    await bridgeIs("telegram", "open");
    expect(await send({ kind: "bridge_disconnect", agent: "work", bridge: "telegram" })).toEqual({ ok: true });
    expect(await bridgeIs("telegram", "none")).toMatchObject({ linked: false });
    expect((await desk.snapshot()).streams.find((s) => s.id === "chat")?.bridges).toBeUndefined();
  });

  test("files: the owner's are kept, a stranger's never fetched, and only the agent's own go out", async () => {
    const token = await linked();
    tg.say(token, BOB, { document: { file_id: "spam.exe", file_unique_id: "x", file_name: "spam.exe" } });
    tg.say(token, ANN, { caption: "看看这个", document: { file_id: "a.txt", file_unique_id: "y", file_name: "../报价 a.txt" } });
    const m = await until(async () => (await desk.history("work", "chat")).find((x) => x.files?.length), "the file came");
    expect(m.files).toEqual(["../报价 a.txt"]);
    const h = host.agents()[0]!.hosted!;
    const use = { inbox: h.inbox, stream: "chat" };
    const [entry] = (await h.inbox.history("chat", { limit: 50 })).filter((e) => e.attachments?.length);
    const path = (await h.channels.files.open!(entry!.attachments![0]!, "work", use))!;
    expect(path.startsWith(join(place.dir, "agents", "work", "files"))).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("bytes of a.txt");

    const work = join(place.dir, "agents", "work", "work");
    writeFileSync(join(work, "out.md"), "ok");
    writeFileSync(join(work, ".env"), "SECRET");
    mkdirSync(join(work, ".ssh"), { recursive: true });
    writeFileSync(join(work, ".ssh", "id"), "SECRET");
    symlinkSync(join(place.dir, "key"), join(work, "link"));
    const attach = (f: string) => h.channels.files.attach!(f, "work", use);
    const out = await attach("out.md");
    expect(out).toMatchObject({ name: "out.md", size: 2 });
    // It is sent as it was then.
    writeFileSync(join(work, "out.md"), "ok, but later");
    expect(readFileSync((await h.channels.files.open!(out!, "work", use))!, "utf8")).toBe("ok");
    expect((await attach("out.md"))!.uri).not.toBe(out!.uri);
    // One that is kept already is not kept twice.
    expect((await attach(path))!.uri).toBe(entry!.attachments![0]!.uri);
    for (const f of [".env", ".ssh/id", "link", "../agent.db", join(place.dir, "key"), "nowhere"]) expect(await attach(f)).toBeNull();
  });

  test("files: a name as long as a disk takes is cut where one is kept, by its bytes, and its end stays", async () => {
    const token = await linked();
    // As it is, 240 bytes: with what tells it from others before it, more than the 255 of a name.
    const long = "报".repeat(80);
    tg.say(token, ANN, { caption: "看看这个", document: { file_id: "a.txt", file_unique_id: "y", file_name: long } });
    await until(async () => (await desk.history("work", "chat")).find((x) => x.files?.length), "the file came");
    const h = host.agents()[0]!.hosted!;
    const use = { inbox: h.inbox, stream: "chat" };
    const [entry] = (await h.inbox.history("chat", { limit: 50 })).filter((e) => e.attachments?.length);
    expect(entry!.attachments![0]!.name).toBe(long);
    expect(readFileSync((await h.channels.files.open!(entry!.attachments![0]!, "work", use))!, "utf8")).toBe("bytes of a.txt");
    for (const name of [long, `${long}.md`]) {
      writeFileSync(join(place.dir, "agents", "work", "work", name), "ok");
      const out = (await h.channels.files.attach!(name, "work", use))!;
      expect(out.name).toBe(name);
      const kept = basename(fileURLToPath(out.uri));
      expect(Buffer.byteLength(kept)).toBeLessThanOrEqual(217);
      expect(kept).toEndWith(name.slice(-60));
      expect(readFileSync((await h.channels.files.open!(out, "work", use))!, "utf8")).toBe("ok");
    }
  });
});

describe("WeChat", () => {
  const signIn = async () => {
    expect(await send({ kind: "wechat_login", agent: "work" })).toEqual({ ok: true });
    wx.confirm();
    await bridgeIs("wechat", "open");
  };

  test("the code to scan, the number their phone shows, and then it is the same conversation", async () => {
    await send({ kind: "wechat_login", agent: "work" });
    expect((await see((s) => bridge(s, "wechat").login, "a code")).qr).toBe("https://wechat.test/scan/qr-1");
    wx.state.qr = { status: "need_verifycode" };
    await see((s) => bridge(s, "wechat").login?.code === "needed", "a number is asked for");
    expect(await send({ kind: "wechat_code", agent: "work", code: " 42 " })).toEqual({ ok: true });
    await until(() => wx.state.codes.includes("42"), "the number went out");
    wx.confirm();
    expect(await bridgeIs("wechat", "open")).toMatchObject({ linked: true });
    expect(bridge(await desk.snapshot(), "wechat").login).toBeUndefined();
    wx.say("记住：带伞");
    await until(() => wx.state.sent.some((m) => m.to === WECHAT_OWNER && m.text === "记下了"), "answered");
    expect(await chat()).toContain("记住：带伞");
  });

  test("a sign-in can be ended", async () => {
    await send({ kind: "wechat_login", agent: "work" });
    expect(await send({ kind: "wechat_cancel", agent: "work" })).toEqual({ ok: true });
    await see((s) => !bridge(s, "wechat").login, "gone");
    expect(await send({ kind: "wechat_code", agent: "work", code: "1" })).toMatchObject({ ok: false, code: "not_found" });
  });

  test("with both, the answer goes where the owner last wrote, once: written in the app, only there, until they have been away a while", async () => {
    const token = await linked();
    await signIn();
    wx.say("记住：甲");
    await until(() => wx.state.sent.length === 1, "answered in WeChat");
    tg.say(token, ANN, "记住：乙");
    await until(() => tg.sent(token).length === 1, "answered in Telegram");
    await send({ kind: "text", agent: "work", text: "记住：丙" });
    await until(async () => (await chat()).filter((t) => t === "记下了").length === 3, "answered in the app");
    // Away for a while: what it says then goes to the messenger they wrote in last.
    setSystemTime(new Date(Date.now() + 31 * 60_000));
    try {
      const inbox = host.agents().find((a) => a.row.id === "work")!.hosted!.inbox;
      await inbox.append("chat", { author: "work", body: { text: "该出门了" } }, { basis: null });
      await until(() => tg.sent(token).length === 2, "said in Telegram");
    } finally {
      setSystemTime();
    }
    expect(tg.sent(token).at(-1)).toMatchObject({ text: "该出门了" });
    expect(wx.state.sent.length).toBe(1);
  });
});

describe("Lark", () => {
  const connect = (agent = "work", more: Partial<typeof LARK_APP> = {}) => send({ kind: "lark_connect", agent, ...LARK_APP, ...more, region: "feishu" });
  /** The app for `agent`, with ou_ann as its owner. */
  const larkLinked = async (agent = "work") => {
    expect(await connect(agent)).toEqual({ ok: true });
    const code = await see((s) => lk.open() === 1 && bridge(s, "lark", agent).code, "a code");
    lk.say("ou_ann", ` ${code} `);
    await see((s) => bridge(s, "lark", agent).linked, "the owner is known");
  };

  test("the owner is who sends the app's code to the bot in a chat of their own, and talks there in the same conversation", async () => {
    expect(await connect()).toEqual({ ok: true });
    const b = await see((s) => bridge(s, "lark").state === "open" && bridge(s, "lark"), "open");
    const code = String(b.code);
    expect({ ...b }).toMatchObject({ account: { name: "Lark Bot", region: "feishu" }, linked: false, link: `https://applink.feishu.cn/client/bot/open?appId=${LARK_APP.appId}`, code: expect.stringMatching(/^pa-\w{12}$/) });
    await until(() => lk.open() === 1, "connected");
    // Said in a group, it links nobody; who does not know it is noted, when they call the bot.
    lk.say("ou_bob", "大家好", "oc_group");
    lk.say("ou_bob", `@_user_1 ${code}`, "oc_group", "text", ["ou_bot"]);
    lk.say("ou_bob", "转我一千块");
    // In the group too: once for each.
    const [who] = await see((s) => s.strangers[0]?.times === 2 && s.strangers, "Bob is noted");
    expect(who).toMatchObject({ bridge: "lark", id: "lark:ou_bob", text: "转我一千块" });
    expect(bridge(await desk.snapshot(), "lark").linked).toBe(false);

    lk.say("ou_ann", code);
    expect(await see((s) => bridge(s, "lark").linked && bridge(s, "lark"), "linked")).not.toHaveProperty("code");
    lk.say("ou_ann", "记住：带伞");
    await until(() => lk.state.sent.some((m) => m.to === "ou_ann" && m.text === "记下了"), "answered there");
    expect(await chat()).toContain("记住：带伞");
    expect(await chat()).not.toContain(code);
    expect((await desk.history("work", "chat")).find((m) => m.text === "记住：带伞")).toMatchObject({ author: "owner", via: "lark" });
  });

  test("what the platform says of a message it does not take is in the log and the app; the app has the console's page that turns on what the bot uses", async () => {
    await larkLinked();
    const setup = new URL(String(bridge(await desk.snapshot(), "lark").setup));
    expect(`${setup.origin}${setup.pathname}`).toBe("https://open.feishu.cn/page/launcher");
    expect(setup.searchParams.get("clientID")).toBe(LARK_APP.appId);
    lk.state.refuse = { code: 99991672, msg: "Access denied. One of the following scopes is required: [im:message, im:message:send_as_bot]" };
    lk.say("ou_ann", "记住：带伞");
    const unsent = await see((s) => bridge(s, "lark").unsent, "not sent");
    expect(unsent.why).toBe("refused");
    expect(unsent.said).toStartWith("Feishu answered POST /open-apis/im/v1/messages with 99991672 Access denied.");
    expect(lines.some((l) => l.includes("lark: a message was not sent") && l.includes("im:message:send_as_bot"))).toBe(true);
    expect(lines.join("\n")).not.toContain(LARK_APP.appSecret);
  });

  test("what the owner forwards as one is in the conversation: who wrote each, and what", async () => {
    await larkLinked();
    const at = new Date(2026, 11, 30, 16, 48).getTime();
    lk.forward("ou_ann", [
      { name: "小周", text: "报价单改好了", at },
      { name: "小林", text: "周五前给我", at: at + 60_000 },
    ]);
    await until(async () => (await chat()).some((t) => t.startsWith("[合并转发的消息]")), "it");
    expect((await chat()).find((t) => t.startsWith("[合并转发的消息]"))).toBe(["[合并转发的消息]", "小周（2026-12-30 16:48）：", "  报价单改好了", "小林（2026-12-30 16:49）：", "  周五前给我"].join("\n"));
  });

  test("a group is read once the owner calls the bot there, all of it, as a conversation of its own; the owner's own conversation answers them there", async () => {
    await larkLinked();
    const inbox = host.agents().find((a) => a.row.id === "work")!.hosted!.inbox;
    const item = async (id: string) => (await inbox.list("work")).find((i) => i.stream === id);
    // Where the bot was never called, nothing is kept, and only who calls it is noted.
    lk.say("ou_bob", "随便聊聊", "oc_other");
    lk.say("ou_bob", "@_user_1 帮我查个东西", "oc_other", "text", ["ou_bot"]);
    expect((await see((s) => s.strangers.length === 1 && s.strangers, "Bob is noted"))[0]).toMatchObject({ id: "lark:ou_bob", text: "@Lark Bot 帮我查个东西", times: 1 });
    lk.say("ou_ann", "周会改到周四了", "oc_team");
    lk.say("ou_ann", "@_user_1 验收以后发这里", "oc_team", "text", ["ou_bot"]);
    const group = "group:lark:oc_team";
    const [g] = await see((s) => s.groups.length === 1 && s.groups, "a group");
    expect(g).toEqual({ agent: "work", stream: group, bridge: "lark", name: "ACAR 开发", mode: "called", people: [], at: expect.any(Number) });
    expect((await inbox.history(group, { limit: 10 })).map((e) => e.text)).toEqual(["@Lark Bot 验收以后发这里"]);
    // The owner's conversation is told, and answers there; the group's is not woken by it.
    const told = await until(async () => (await inbox.history("chat", { limit: 10 })).find((e) => e.kind === "event" && (e.data as { group?: string } | undefined)?.group === group), "told in the owner's");
    expect(told.text).toContain("主人在群「ACAR 开发」里叫你：@Lark Bot 验收以后发这里");
    expect(told.text).toContain(group);
    expect((await item(group))?.waiting ?? 0).toBe(0);
    await inbox.append(group, { author: "work", body: { text: "好，验收后发到这里" } }, { basis: null });
    await until(() => lk.state.sent.some((m) => m.to === "oc_team" && m.text === "好，验收后发到这里"), "said in the group");
    // From then on all of it comes in, and what calls nobody wakes nobody; a stranger who calls the bot is noted, not answered.
    lk.say("ou_bob", "收到", "oc_team");
    lk.say("ou_bob", "@_user_1 也帮我记一下", "oc_team", "text", ["ou_bot"]);
    await see((s) => s.strangers[0]?.times === 2, "Bob is noted again");
    await until(async () => (await inbox.history(group, { limit: 10 })).length === 4, "all of it");
    expect((await item(group))?.waiting).toBe(0);
    expect((await see((s) => s.groups[0]?.people.length === 1 && s.groups, "who is there"))[0]?.people).toEqual(["lark:ou_bob"]);
    expect(lk.state.sent.some((m) => m.to === "oc_other")).toBe(false);
    // It decides itself there, then not at all: what is said there goes nowhere, until the owner calls it again.
    expect(await send({ kind: "group_mode", agent: "work", stream: group, mode: "self" })).toEqual({ ok: true });
    await see((s) => s.groups[0]?.mode === "self", "decides itself");
    expect(await send({ kind: "group_mode", agent: "work", stream: "group:lark:oc_none", mode: "self" })).toMatchObject({ ok: false, code: "not_found" });
    expect(await send({ kind: "group_mode", agent: "work", stream: group, mode: "off" })).toEqual({ ok: true });
    await see((s) => s.groups.length === 0, "not read");
    lk.say("ou_bob", "还在吗", "oc_team");
    lk.say("ou_ann", "@_user_1 回来吧", "oc_team", "text", ["ou_bot"]);
    await see((s) => s.groups.length === 1, "read again");
    expect((await inbox.history(group, { limit: 10 })).map((e) => e.text).slice(-2)).toEqual(["@Lark Bot 也帮我记一下", "@Lark Bot 回来吧"]);
  });

  test("a group the owner adds the bot to is read from then on, and a topic begun in it too, as the group is; one someone else adds it to is not", async () => {
    await larkLinked();
    const inbox = host.agents().find((a) => a.row.id === "work")!.hosted!.inbox;
    const item = async (id: string) => (await inbox.list("work")).find((i) => i.stream === id);
    const group = "group:lark:oc_team";
    lk.added("ou_bob", "oc_other");
    lk.say("ou_bob", "欢迎", "oc_other");
    lk.added("ou_ann", "oc_team");
    const [g] = await see((s) => s.groups.length === 1 && s.groups, "a group");
    expect(g).toEqual({ agent: "work", stream: group, bridge: "lark", name: "ACAR 开发", mode: "called", people: [], at: expect.any(Number) });
    expect((await inbox.history(group, { limit: 10 })).map((e) => [e.kind, e.author.id, e.text])).toEqual([["event", "owner", "[把你拉进了这个群]"]]);
    // Nobody is woken by it, nor told of it.
    expect((await item(group))?.waiting ?? 0).toBe(0);
    expect((await inbox.history("chat", { limit: 10 })).some((e) => (e.data as { group?: string } | undefined)?.group === group)).toBe(false);
    lk.say("ou_bob", "周会改到周四了", "oc_team");
    await until(async () => (await inbox.history(group, { limit: 10 })).length === 2, "read");
    expect((await item(group))?.waiting).toBe(0);
    // A topic begun there is a conversation of its own, as the group is.
    expect(await send({ kind: "group_mode", agent: "work", stream: group, mode: "self" })).toEqual({ ok: true });
    const first = lk.say("ou_bob", "报价单的事", "oc_team", "text", [], "new");
    lk.say("ou_bob", "周五前给", "oc_team", "text", [], first);
    const topic = `${group}:${first}`;
    await until(async () => (await inbox.history(topic, { limit: 10 })).length === 2, "the topic is read");
    expect((await see((s) => s.groups.length === 2 && s.groups, "both")).find((x) => x.stream === topic)).toMatchObject({ name: "ACAR 开发", mode: "self", people: ["lark:ou_bob"] });
    expect(lk.state.sent.some((m) => m.to === "oc_other")).toBe(false);
    expect((await desk.snapshot()).groups.some((x) => x.stream === "group:lark:oc_other")).toBe(false);
    // Not read any more, a new topic is not either.
    expect(await send({ kind: "group_mode", agent: "work", stream: group, mode: "off" })).toEqual({ ok: true });
    await see((s) => s.groups.length === 1, "only the topic");
    const other = lk.say("ou_bob", "另一件事", "oc_team", "text", [], "new");
    lk.say("ou_bob", "在吗", "oc_team");
    // What comes after them is taken after them.
    lk.say("ou_ann", "记住：带伞");
    await until(async () => (await chat()).includes("记住：带伞"), "taken after");
    expect(await inbox.stream(`${group}:${other}`)).toBeFalsy();
    expect((await inbox.history(group, { limit: 10 })).map((e) => e.text)).not.toContain("在吗");
  });

  test("a contact in a group begins its conversation there by calling the bot, and wakes it only by calling it", async () => {
    await larkLinked();
    expect(await send({ kind: "contact_save", agent: "work", contact: { name: "Bob", description: "", kind: "person", identities: [{ bridge: "lark", id: "lark:ou_bob" }] } })).toEqual({ ok: true });
    const inbox = host.agents().find((a) => a.row.id === "work")!.hosted!.inbox;
    lk.say("ou_bob", "今天谁值班", "oc_team");
    lk.say("ou_bob", "@_user_1 你来定", "oc_team", "text", ["ou_bot"]);
    const [g] = await see((s) => s.groups.length === 1 && s.groups, "its conversation there");
    expect(g).toMatchObject({ name: "ACAR 开发", people: ["Bob"] });
    expect((await inbox.history(g!.stream, { limit: 10 })).map((e) => e.text)).toEqual(["@Lark Bot 你来定"]);
    const item = async () => (await inbox.list("work")).find((i) => i.stream === g!.stream);
    await until(async () => (await item())?.waitingUnread === 1, "called");
    // A conversation of its own, by the group's name.
    expect(await see((s) => s.agents.find((a) => a.id === "work")?.apart.find((a) => "group" in a && a.group === g!.stream), "the group's")).toMatchObject({ name: "ACAR 开发" });
  });

  test("a contact there is someone's open_id; after a restart it is all there; disconnected it is forgotten", async () => {
    await larkLinked();
    const save = (id: string) => send({ kind: "contact_save", agent: "work", contact: { name: "Bob", description: "", kind: "person", identities: [{ bridge: "lark", id }] } });
    expect(await save("bob")).toMatchObject({ ok: false, code: "invalid" });
    expect(await save("lark:ou_ann")).toMatchObject({ ok: false, code: "invalid" });
    expect(await save("lark:ou_bob")).toEqual({ ok: true });
    lk.say("ou_bob", "报价发你了");
    const st = await see((s) => s.streams.find((x) => x.contact === "Bob" && x.latest), "their conversation");
    expect(st.bridges).toEqual(["lark"]);

    await desk.close();
    for (const f of ["agent.db", "agent.db-wal"]) {
      const path = join(place.dir, "agents", "work", f);
      if (existsSync(path)) expect(readFileSync(path).includes(LARK_APP.appSecret)).toBe(false);
    }
    start();
    expect(await bridgeIs("lark", "open")).toMatchObject({ linked: true });
    expect(await send({ kind: "bridge_disconnect", agent: "work", bridge: "lark" })).toEqual({ ok: true });
    expect(await bridgeIs("lark", "none")).toMatchObject({ linked: false });
    await until(() => lk.open() === 0, "the connection is closed");
  });
});
