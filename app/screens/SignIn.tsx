// A sign-in to a plugin's server: begun here, done in the browser, and what to
// do when that does not come back.
import { signal, Text, token, View } from "nsh";

import { Button, Field, TextField, TextLink, type } from "../components";
import type { SignInView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { beginSignIn, opens, type ServerAt } from "../data/signin";
import { refusalWord, signInWord } from "../data/words";

export type { ServerAt };

export const panel = () => ({ padding: 12, gap: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") });

/** Begins one and opens its page. `onProblem`: why it could not be begun, by its code. */
export function signingIn(desk: Desk, onProblem?: (code: string | undefined) => void) {
  const busy = signal(false);
  const problem = signal<string | null>(null);
  const unopened = signal<string | null>(null);
  const show = async (url: string) => unopened.set((await opens(url)) ? null : url);
  const begin = async (at: ServerAt) => {
    if (busy()) return;
    busy.set(true);
    problem.set(null);
    unopened.set(null);
    const r = await beginSignIn(desk, at);
    busy.set(false);
    if (!r.ok) {
      problem.set(signInWord[r.code ?? ""] ?? refusalWord(r));
      onProblem?.(r.code);
    } else if (r.url && !r.opened) unopened.set(r.url);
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
    const { agent, name, package: of, project } = props.at;
    const r = await props.desk.command({ kind: "plugin_login_finish", agent, name, ...(of ? { package: of } : {}), ...(project ? { project } : {}), given });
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
