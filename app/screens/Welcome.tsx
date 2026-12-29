// 现在, before there is any agent: what to call you, a runtime that works, the
// first agent. Each step folds into a line once it is done; nothing here is
// asked again, and each has its own place later.
import { signal, Text, token, View } from "nsh";

import { Button, Card, Glyph, PageHead, TextField, TextLink, type } from "../components";
import type { Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { ready, refusalWord, usable } from "../data/words";
import { AgentForm, type Draft, RemovedList } from "./AgentForm";
import { Failed } from "./parts";
import { RuntimeList } from "./Runtimes";

export function Welcome(props: { desk: Desk; draft: Draft; onDraft: (d: Draft) => void; onDone: (agent: string) => void; onRuntime: (id?: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const renaming = signal(false);
  const name = signal(s().owner.name ?? "");
  const failed = signal<string | null>(null);
  const named = () => !!s().owner.name && !renaming();
  const working = () => s().runtimes.filter(ready);
  const looking = () => !working().length && s().runtimes.some((r) => !r.install);
  const call = async () => {
    const given = name().trim();
    if (!given) return failed.set("写个称呼，之后随时能改");
    const r = await props.desk.command({ kind: "owner_update", name: given });
    failed.set(r.ok ? null : `没记下：${refusalWord(r)}`);
    if (r.ok) renaming.set(false);
  };
  return (
    <>
      <PageHead title="从这里开始" sub="三件事，做完就有第一个 agent 了" />
      <Step done={named()} title="怎么称呼你" line={named() ? s().owner.name! : undefined} action={named() ? { label: "改称呼", press: () => renaming.set(true) } : undefined}>
        <If when={!named()}>
          <View class="gap-2">
            <View class="flex-row items-center gap-2">
              <TextField width={240} placeholder="你的名字或称呼" label="怎么称呼你" value={name()} onChange={(v) => name.set(v)} onSubmit={() => void call()} />
              <Button kind="primary" label="就这样" onPress={() => void call()} />
            </View>
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>agent 和你说话、记事的时候用</Text>
            <Failed text={failed()} />
          </View>
        </If>
      </Step>
      <Step
        done={working().length > 0}
        title="一个能用的运行时"
        line={working().length ? working().map((r) => r.name).join("、") : looking() ? "正在看这台电脑上有什么" : "agent 靠它思考和动手。装一个，登录上"}
        action={working().length ? { label: "看全部", press: () => props.onRuntime() } : undefined}
      />
      <If when={!working().length && !looking()}>
        <RuntimeList desk={props.desk} brief />
      </If>
      <Step done={false} later={!named() || !s().runtimes.some(usable)} title="第一个 agent" line={!named() || !s().runtimes.some(usable) ? "前面两件做完就能建" : undefined}>
        <If when={named() && s().runtimes.some(usable)}>
          <AgentForm desk={props.desk} draft={props.draft} onDraft={props.onDraft} onDone={props.onDone} onRuntime={props.onRuntime} />
        </If>
      </Step>
      <RemovedList desk={props.desk} onBack={props.onDone} />
    </>
  );
}

function Step(props: { title: string; done: boolean; later?: boolean; line?: string; action?: { label: string; press: () => void }; children?: any }) {
  return (
    <Card gap={16} pad={20}>
      <View class="flex-row items-center gap-3">
        <Glyph status={props.done ? "done" : props.later ? "planned" : "waiting"} />
        <View class="flex-1 flex-row flex-wrap items-center gap-2" style={{ minWidth: 0 }}>
          <Text style={{ ...type.body, fontWeight: "600", color: props.later ? token("muted-foreground") : token("foreground") }}>{props.title}</Text>
          <If when={props.line}>
            <Text style={{ ...type.body, color: token("muted-foreground"), flexShrink: 1 }}>{props.line}</Text>
          </If>
        </View>
        <If when={props.action}>{(a) => <TextLink label={a().label} onPress={() => a().press()} />}</If>
      </View>
      {props.children}
    </Card>
  );
}
