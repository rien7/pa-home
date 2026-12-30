// What an agent with a Feishu or Lark app has besides its bot: the platform's
// own CLI (`lark-cli`, of `@larksuite/cli`), set up as that app through the
// environment of its sessions, and told how to use it. And voice messages
// written down, where ffmpeg can make of them what the platform takes.

import type { LarkAccount } from "@rien7/agent/bridges/lark";

/** What a session's environment has of the app, for `lark-cli`. */
export const larkEnv = (app: LarkAccount): Record<string, string> => ({
  LARKSUITE_CLI_APP_ID: app.appId,
  LARKSUITE_CLI_APP_SECRET: app.appSecret,
  LARKSUITE_CLI_BRAND: app.region === "lark" ? "lark" : "feishu",
});

/** What every session is told while the app is there; read by the model. */
export function larkNote(app: LarkAccount): string {
  const name = app.region === "lark" ? "Lark" : "Feishu";
  return `## ${name}

The owner connected a ${name} app: its bot is how people reach you in ${name}. For the rest of ${name} (docs, wiki, sheets, base, calendar, tasks, drive, contacts, mail, meetings) use \`lark-cli\`; where it is not installed, \`npx -y @larksuite/cli@latest\` in its place. It is set up as that app through your environment: never run \`lark-cli config init\`.

- Before a kind of work you have not done with it, read its skill: \`lark-cli skills list\`, then \`lark-cli skills read lark-shared\` and the one for the work (\`lark-doc\`, \`lark-calendar\`, \`lark-task\`, \`lark-base\`, \`lark-sheets\`, \`lark-drive\`, \`lark-contact\`, …). Look a command up with \`--help\` or \`lark-cli schema <method>\` instead of guessing flags.
- \`--as bot\` is the app, and sees only what was shared with it: an empty answer may mean just that. The owner's own calendar, docs and tasks need \`--as user\`, and for that the owner signs in once: run \`lark-cli auth login --recommend --no-wait --json\`, give them the verification URL it prints, and when they say they are done, run \`lark-cli auth login --device-code <its device_code>\`.
- Output is JSON: success is \`"ok": true\` or exit code 0, not \`code == 0\`. Exit code 10 is a high-risk write: say what it would do and add the flag its \`hint\` names only once the owner agrees. Preview a write you are unsure of with \`--dry-run\`. File arguments are paths relative to the working directory.
- Never run \`lark-cli event\` (\`consume\`, \`+subscribe\` or any other): it opens the app's long connection, and the messages meant for you would go there instead.
- Talk to people through your conversations here, not with \`lark-cli im +messages-send\`; \`im\` is for reading chats and what a conversation cannot do.
- Never print, write down or send the app's secret or a token.`;
}

/** A voice message as 16 kHz 16-bit mono PCM, by ffmpeg; null when it could not. */
export type Pcm = (audio: { bytes: Uint8Array; mediaType?: string }) => Promise<Uint8Array | null>;

/** ffmpeg on the PATH, or null: then voice messages stay files. */
export function ffmpegPcm(bin = Bun.which("ffmpeg"), ms = 30_000): Pcm | null {
  if (!bin) return null;
  return async ({ bytes }) => {
    const p = Bun.spawn([bin, "-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", "16000", "pipe:1"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
    const timer = setTimeout(() => p.kill(), ms);
    try {
      // Read while it is written: a full pipe would hold both up.
      const read = new Response(p.stdout).arrayBuffer();
      p.stdin.write(bytes);
      await p.stdin.end();
      const [out, code] = await Promise.all([read, p.exited]);
      return code === 0 && out.byteLength ? new Uint8Array(out) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
