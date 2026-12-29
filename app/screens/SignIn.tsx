// A sign-in to a plugin's server: begun here, done in the browser, and what to
// do when that does not come back.
import { openUrl, signal, Text, token, View } from "nsh";

import { Button, Field, TextField, TextLink, type } from "../components";
import type { SignInView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { refusalWord, signInWord } from "../data/words";

/** A server: one the owner gave the agent by hand, or one of a plugin. */
export type ServerAt = { agent: string; name: string; package?: string };

export const panel = () => ({ padding: 12, gap: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") });

/** Begins one and opens its page. `onProblem`: why it could not be begun, by its code. */
export function signingIn(desk: Desk, onProblem?: (code: string | undefined) => void) {
  const busy = signal(false);
  const problem = signal<string | null>(null);
  const unopened = signal<string | null>(null);
  const show = (url: string) =>
    openUrl(url)
      .then((o) => unopened.set(o.opened ? null : url))
      .catch(() => unopened.set(url));
  const begin = async ({ agent, name, package: of }: ServerAt) => {
    if (busy()) return;
    busy.set(true);
    problem.set(null);
    unopened.set(null);
    const r = await desk.command({ kind: "plugin_login", agent, name, ...(of ? { package: of } : {}), say: { done: "登录好了，可以关掉这一页，回到应用里", failed: "没登录成，回到应用里再试一次" } });
    busy.set(false);
    if (!r.ok) {
      problem.set(signInWord[r.code ?? ""] ?? refusalWord(r));
      onProblem?.(r.code);
    } else if (r.open) await show(r.open);
  };
  return { busy, problem, unopened, show, begin };
}

/** The button's word, by how the last one went; null: one is open in the browser. */
export const signInLabel = (busy: boolean, s: SignInView | undefined) => (s && !s.problem ? null : busy ? "正在打开" : s?.problem ? "再登录一次" : "登录");

/** A sign-in that is open in the browser. */
export function SignIn(props: { at: ServerAt; unopened: string | null; onOpen: () => void; desk: Desk }) {
  const draft = signal("");
  const error = signal<string | null>(null);
  const finish = async () => {
    const given = draft().trim();
    if (!given) return;
    const { agent, name, package: of } = props.at;
    const r = await props.desk.command({ kind: "plugin_login_finish", agent, name, ...(of ? { package: of } : {}), given });
    if (r.ok) draft.set("");
    else error.set(signInWord[r.code ?? ""] ?? refusalWord(r));
  };
  return (
    <View style={panel()}>
      <Text style={{ ...type.body, color: token("foreground") }}>在浏览器里登录，登好了这里会自己接上</Text>
      <If when={props.unopened}>
        <View selectable>
          <Text style={{ ...type.caption, color: token("destructive") }}>{`打不开浏览器，把这个地址复制过去：${props.unopened}`}</Text>
        </View>
      </If>
      <Field label="浏览器停在打不开的页面？" error={error()} hint="把地址栏里的整个地址贴到这里">
        <View class="flex-row items-center gap-2">
          <TextField small grow placeholder="http://127.0.0.1…" label="登录完的地址" value={draft()} onChange={(v) => (draft.set(v), error.set(null))} onSubmit={() => void finish()} />
          <Button small label="接上" onPress={() => void finish()} />
        </View>
      </Field>
      <TextLink label="再打开一次登录页" onPress={props.onOpen} />
    </View>
  );
}
