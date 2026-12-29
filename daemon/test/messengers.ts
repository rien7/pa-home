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
    /** Someone writes to a bot, in private unless `chat` says where. */
    say(token: string, from: { id: number; name: string }, what: string | Json, chat?: { id: number; type: string }) {
      const bot = bots.get(token)!;
      const id = ids++;
      bot.updates.push({
        update_id: id,
        message: { message_id: id, date: Math.floor(Date.now() / 1000), from: { id: from.id, is_bot: false, first_name: from.name }, chat: chat ?? { id: from.id, type: "private" }, ...(typeof what === "string" ? { text: what } : what) },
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
