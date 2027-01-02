// Stand-ins for the messengers' servers, on this machine: a Telegram Bot API
// with any number of bots, and WeChat's iLink API with one.

type Json = Record<string, unknown>;

export function fakeTelegram() {
  const bots = new Map<string, { id: number; username: string; updates: Json[]; sent: { chat: string; text: string }[]; wake: () => void }>();
  let ids = 1;
  /** Every request fails like this while it is set. */
  let down: number | null = null;
  const server = Bun.serve({
    port: 0,
    idleTimeout: 60,
    async fetch(req) {
      const url = new URL(req.url);
      if (down) return new Response("", { status: down });
      const file = url.pathname.match(/^\/file\/bot[^/]+\/(.+)$/);
      if (file) return new Response(`bytes of ${file[1]}`);
      const [, token = "", method = ""] = url.pathname.match(/^\/bot([^/]+)\/(\w+)$/) ?? [];
      const bot = bots.get(token);
      if (!bot) return Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 });
      const p = (await req.json().catch(() => ({}))) as Json;
      const ok = (result: unknown) => Response.json({ ok: true, result });
      switch (method) {
        case "getMe":
          return ok({ id: bot.id, is_bot: true, first_name: "Bot", username: bot.username });
        case "getUpdates": {
          if (p.offset !== undefined) bot.updates = bot.updates.filter((u) => (u.update_id as number) >= (p.offset as number));
          if (!bot.updates.length)
            await new Promise<void>((r) => {
              const t = setTimeout(r, 200);
              bot.wake = () => (clearTimeout(t), r());
              req.signal.addEventListener("abort", bot.wake);
            });
          return ok(bot.updates);
        }
        case "sendMessage":
          bot.sent.push({ chat: String(p.chat_id), text: String(p.text) });
          return ok({ message_id: ids++ });
        case "getFile":
          return ok({ file_path: String(p.file_id), file_size: 12 });
        case "getChat": {
          // Bots find each other by @username.
          const it = [...bots.values()].find((b) => `@${b.username}`.toLowerCase() === String(p.chat_id).toLowerCase() || String(b.id) === String(p.chat_id));
          return it ? ok({ id: it.id, type: "private", username: it.username, first_name: "Bot" }) : Response.json({ ok: false, error_code: 400, description: "Bad Request: chat not found" }, { status: 400 });
        }
        default:
          return ok(true);
      }
    },
  });
  return {
    url: `http://localhost:${server.port}`,
    /** A new bot; its token. */
    bot(id: number, username: string) {
      const token = `${id}:secret-${username}`;
      bots.set(token, { id, username, updates: [], sent: [], wake: () => {} });
      return token;
    },
    revoke: (token: string) => void bots.delete(token),
    sent: (token: string) => bots.get(token)?.sent ?? [],
    /** Someone writes to a bot, in private unless `chat` says where; `bot`: another bot does. */
    say(token: string, from: { id: number; name: string; bot?: boolean }, what: string | Json, chat?: { id: number; type: string }) {
      const bot = bots.get(token)!;
      const id = ids++;
      bot.updates.push({
        update_id: id,
        message: { message_id: id, date: Math.floor(Date.now() / 1000), from: { id: from.id, is_bot: from.bot ?? false, first_name: from.name }, chat: chat ?? { id: from.id, type: "private" }, ...(typeof what === "string" ? { text: what } : what) },
      });
      bot.wake();
    },
    down(status: number | null) {
      down = status;
      for (const b of bots.values()) b.wake();
    },
    close: () => server.stop(true),
  };
}

export const WECHAT_OWNER = "ann@im.wechat";

export function fakeWechat() {
  const state = { qr: { status: "wait" } as Json, msgs: [] as Json[], at: 0, sent: [] as { to: string; text: string }[], codes: [] as string[] };
  let wake = () => {};
  const server = Bun.serve({
    port: 0,
    idleTimeout: 60,
    async fetch(req) {
      const url = new URL(req.url);
      const path = url.pathname.replace("/ilink/bot/", "");
      if (path === "get_bot_qrcode") return Response.json({ qrcode: "qr-1", qrcode_img_content: "https://wechat.test/scan/qr-1" });
      if (path === "get_qrcode_status") {
        const code = url.searchParams.get("verify_code");
        if (code) state.codes.push(code);
        return Response.json(state.qr);
      }
      const body = (await req.json()) as Json;
      if (req.headers.get("authorization") !== "Bearer wx-token") return Response.json({ ret: -14, errmsg: "session timeout" });
      if (path === "getupdates") {
        const from = Number(String(body.get_updates_buf).replace("c", "") || 0);
        const next = state.msgs.slice(from);
        if (!next.length)
          await new Promise<void>((r) => {
            const t = setTimeout(r, 200);
            wake = () => (clearTimeout(t), r());
            req.signal.addEventListener("abort", wake);
          });
        return Response.json({ ret: 0, msgs: next, get_updates_buf: `c${from + next.length}` });
      }
      if (path === "sendmessage") {
        const m = body.msg as { to_user_id: string; item_list: [{ text_item?: { text?: string } }] };
        state.sent.push({ to: m.to_user_id, text: m.item_list[0].text_item?.text ?? "" });
      }
      return Response.json({ ret: 0, typing_ticket: "t" });
    },
  });
  const url = `http://localhost:${server.port}`;
  return {
    state,
    url,
    /** They confirmed on the phone. */
    confirm: () => void (state.qr = { status: "confirmed", bot_token: "wx-token", ilink_bot_id: "bot-1", ilink_user_id: WECHAT_OWNER, baseurl: url }),
    say(text: string) {
      state.msgs.push({ message_id: state.msgs.length + 1, from_user_id: WECHAT_OWNER, message_type: 1, context_token: `ctx-${state.msgs.length}`, create_time_ms: Date.now(), item_list: [{ type: 1, text_item: { text } }] });
      wake();
    },
    close: () => server.stop(true),
  };
}

// The open platform of Feishu and Lark, with one app: its REST API, and its
// long connection, a WebSocket of protobuf frames (`pbbp2.Frame`).

type Frame = { seq: bigint; log: bigint; service: number; method: number; headers: [string, string][]; payload?: Uint8Array };

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

function encodeFrame(f: Frame): Uint8Array {
  const out: number[] = [];
  const varint = (n: bigint) => {
    let v = BigInt.asUintN(64, n);
    while (v > 0x7fn) (out.push(Number(v & 0x7fn) | 0x80), (v >>= 7n));
    out.push(Number(v));
  };
  const chunk = (field: number, b: Uint8Array | number[]) => (varint(BigInt((field << 3) | 2)), varint(BigInt(b.length)), out.push(...b));
  const int = (field: number, n: bigint | number) => (varint(BigInt(field << 3)), varint(BigInt(n)));
  int(1, f.seq);
  int(2, f.log);
  int(3, f.service);
  int(4, f.method);
  for (const [k, v] of f.headers) {
    const key = utf8.encode(k);
    const value = utf8.encode(v);
    chunk(5, [0x0a, key.length, ...key, 0x12, value.length, ...value]);
  }
  if (f.payload) chunk(8, f.payload);
  return Uint8Array.from(out);
}

function decodeFrame(b: Uint8Array): Frame {
  let at = 0;
  const varint = () => {
    let v = 0n;
    for (let s = 0n; ; s += 7n) {
      const x = b[at++]!;
      v |= BigInt(x & 0x7f) << s;
      if (x < 0x80) return v;
    }
  };
  const f: Frame = { seq: 0n, log: 0n, service: 0, method: 0, headers: [] };
  while (at < b.length) {
    const tag = Number(varint());
    if ((tag & 7) === 0) {
      const v = varint();
      if (tag >> 3 === 1) f.seq = v;
      else if (tag >> 3 === 2) f.log = v;
      else if (tag >> 3 === 3) f.service = Number(v);
      else if (tag >> 3 === 4) f.method = Number(v);
      continue;
    }
    const n = Number(varint());
    const part = b.subarray(at, (at += n));
    if (tag >> 3 === 5) {
      const key = fromUtf8.decode(part.subarray(2, 2 + part[1]!));
      const rest = part.subarray(2 + part[1]!);
      f.headers.push([key, fromUtf8.decode(rest.subarray(2, 2 + rest[1]!))]);
    } else if (tag >> 3 === 8) f.payload = part.slice();
  }
  return f;
}

export const LARK_APP = { appId: "cli_0000000000000001", appSecret: "larksecret0001" };

export function fakeLark() {
  const state = { secret: LARK_APP.appSecret, sent: [] as { to: string; text: string }[], connections: 0, /** What a send is answered with instead, while set. */ refuse: null as { code: number; msg: string } | null, /** Groups' names, by chat id. */ chats: new Map<string, string>([["oc_team", "ACAR 开发"]]) };
  const sockets = new Set<import("bun").ServerWebSocket<undefined>>();
  const pending = new Map<string, Uint8Array>();
  /** What each forward holds, as the platform gives it. */
  const forwards = new Map<string, Json[]>();
  let ids = 1;
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const server: Bun.Server<undefined> = Bun.serve({
    port: 0,
    async fetch(req, srv) {
      const path = new URL(req.url).pathname;
      if (path === "/ws") return srv.upgrade(req, { data: undefined }) ? undefined : new Response("no", { status: 400 });
      if (path === "/open-apis/auth/v3/tenant_access_token/internal") {
        const p = (await req.json()) as Json;
        return p.app_id === LARK_APP.appId && p.app_secret === state.secret ? json({ code: 0, tenant_access_token: "t-1", expire: 7200 }) : json({ code: 10014, msg: "app secret invalid" }, 400);
      }
      if (path === "/callback/ws/endpoint") {
        const p = (await req.json()) as Json;
        if (p.AppSecret !== state.secret) return json({ code: 514, msg: "auth failed" });
        return json({ code: 0, data: { URL: `ws://localhost:${srv.port}/ws?device_id=d&service_id=1`, ClientConfig: { PingInterval: 120 } } });
      }
      if (req.headers.get("authorization") !== "Bearer t-1") return json({ code: 99991663, msg: "invalid token" }, 400);
      if (path === "/open-apis/bot/v3/info") return json({ code: 0, bot: { open_id: "ou_bot", app_name: "Lark Bot" } });
      if (path.startsWith("/open-apis/contact/v3/users/")) return json({ code: 41050, msg: "no user authority" }, 400);
      if (path.startsWith("/open-apis/im/v1/chats/")) {
        const name = state.chats.get(decodeURIComponent(path.split("/").at(-1) ?? ""));
        return name ? json({ code: 0, data: { name } }) : json({ code: 232011, msg: "operator not in chat" }, 400);
      }
      if (path === "/open-apis/im/v1/messages" || path.endsWith("/reply")) {
        if (state.refuse) return json(state.refuse, 400);
        const p = (await req.json()) as Json;
        const content = JSON.parse(String(p.content));
        // Text, or a post's Markdown.
        const text = content.text ?? content.zh_cn?.content?.[0]?.[0]?.text ?? "";
        state.sent.push({ to: String(p.receive_id ?? "reply"), text: String(text) });
        return json({ code: 0, data: { message_id: `om_out_${ids++}` } });
      }
      const held = forwards.get(decodeURIComponent(path.split("/").at(-1) ?? ""));
      if (req.method === "GET" && held) return json({ code: 0, data: { items: held } });
      return json({ code: 0, data: {} });
    },
    websocket: {
      open(ws) {
        state.connections++;
        sockets.add(ws);
        for (const f of pending.values()) ws.send(f);
      },
      close: (ws) => void sockets.delete(ws),
      message(ws, data) {
        const f = decodeFrame(new Uint8Array(data as Buffer));
        const type = f.headers.find(([k]) => k === "type")?.[1];
        if (f.method === 0 && type === "ping") ws.send(encodeFrame({ ...f, headers: [["type", "pong"]] }));
        else if (f.method === 1 && JSON.parse(fromUtf8.decode(f.payload)).code === 200) pending.delete(f.headers.find(([k]) => k === "message_id")?.[1] ?? "");
      },
    },
  });
  return {
    state,
    url: `http://localhost:${server.port}`,
    open: () => sockets.size,
    /** Someone forwards messages to the bot as one, in a chat of their own: who wrote each, and what. */
    forward(from: string, items: { name: string; text: string; at: number }[]) {
      // The id `say` gives it, after the event's own.
      const id = `om_in_${ids + 1}`;
      forwards.set(id, [{ message_id: id, msg_type: "merge_forward" }, ...items.map((m, i) => ({ message_id: `om_sub_${i}`, msg_type: "text", body: { content: JSON.stringify({ text: m.text }) }, create_time: String(m.at), sender: { id: "ou_x", name: m.name }, upper_message_id: id }))]);
      this.say(from, "Merged and Forwarded Message", undefined, "merge_forward");
    },
    /** Someone adds the bot to a group. */
    added(from: string, group: string) {
      this.push("im.chat.member.bot.added_v1", { chat_id: group, operator_id: { open_id: from }, external: false, name: state.chats.get(group) ?? "" });
    },
    /** Someone writes to the bot, in a chat of their own unless `group` says where; `at`: whom it @s, by open_id (the bot is `ou_bot`); `topic`: in a topic, by its first message, or `new`: the first. Its id. */
    say(from: string, text: string, group?: string, type = "text", at: string[] = [], topic?: string) {
      const message = `om_in_${ids + 1}`;
      this.push("im.message.receive_v1", {
        sender: { sender_id: { open_id: from }, sender_type: "user" },
        message: { message_id: message, create_time: String(Date.now()), chat_id: group ?? `oc_p2p_${from}`, chat_type: group ? "group" : "p2p", message_type: type, content: JSON.stringify(type === "text" ? { text } : { content: text }), ...(topic ? { thread_id: `omt_${topic}`, ...(topic === "new" ? {} : { root_id: topic }) } : {}), ...(at.length ? { mentions: at.map((open_id, i) => ({ key: `@_user_${i + 1}`, name: open_id === "ou_bot" ? "Lark Bot" : open_id, id: { open_id } })) } : {}) },
      });
      return message;
    },
    push(type: string, payload: unknown) {
      const id = `ev_${ids++}`;
      ids++;
      const event = { schema: "2.0", header: { event_id: id, event_type: type }, event: payload };
      const f = encodeFrame({ seq: 1n, log: 1n, service: 1, method: 1, headers: [["type", "event"], ["message_id", id], ["sum", "1"], ["seq", "0"]], payload: utf8.encode(JSON.stringify(event)) });
      pending.set(id, f);
      for (const ws of sockets) ws.send(f);
    },
    close: () => server.stop(true),
  };
}
