// Plugin page · conversations. Not a chat: a stream reads as a log of what came
// in and what the agent did about it. Each message is a row; each turn it took
// is one quiet line between them, with its glyph. What the filter held back
// waits at the bottom of the list with the reason.
import { Scroll, type ScrollRef, signal, Text, token, View } from "nsh";

import { Button, CallLine, Card, CardHead, Face, floatShadow, Glyph, Icon, ListRow, Mark, narrow, num, TextField, type } from "../../../components";

import { Back, padX, Shell } from "./shell";
import { streams, thread, toneOf } from "./state";

/** `pane` is what a narrow window shows: the list, or one stream opened from it. `at` is where the log opens. */
export function StreamsPage(props: { pane?: "list" | "detail"; at?: "latest" | "earlier" }) {
  const open = streams.filter((s) => !s.held);
  const held = streams.filter((s) => s.held);
  let log: ScrollRef | undefined;
  // A log opens at its latest turn and stays there while it grows; the pill
  // appears only once you scroll up.
  const atEnd = signal(props.at !== "earlier");
  const stick = () => {
    if (atEnd()) log?.scrollTo({ y: 1e6, animated: false });
  };
  const List = () => (
        <View class="gap-1" style={{ width: narrow() ? undefined : token("width-list"), flex: narrow() ? 1 : undefined, borderRightWidth: narrow() ? 0 : 1, borderColor: token("border"), paddingVertical: 24, paddingHorizontal: 12 }}>
          <Text style={{ ...type.title, color: token("foreground"), paddingHorizontal: 8, paddingBottom: 12 }}>对话</Text>
          <Each of={open}>
            {(s, i) => (
              <ListRow selected={i() === 0}>
                <View style={{ paddingTop: 2 }}>
                  <Face tone={toneOf(s().agent)} mood={i() === 0 ? "working" : "idle"} size={20} />
                </View>
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1" style={{ ...type.body, color: token("foreground"), fontWeight: "600", numberOfLines: 1 }}>
                      {s().name}
                    </Text>
                    <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{s().at}</Text>
                  </View>
                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{s().last}</Text>
                </View>
              </ListRow>
            )}
          </Each>
          <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 8, paddingTop: 16, paddingBottom: 4 }}>被挡下的</Text>
          <Each of={held}>
            {(s) => (
              <ListRow>
                <View style={{ paddingTop: 4, width: 20, alignItems: "center" }}>
                  <Glyph status="held" size={10} />
                </View>
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>
                      {s().name}
                    </Text>
                    <Text style={{ ...type.caption, ...num, color: token("wait"), fontWeight: "600" }}>{`${s().unread} 条`}</Text>
                  </View>
                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{s().held}</Text>
                </View>
              </ListRow>
            )}
          </Each>
        </View>

  );
  const Detail = () => (
        <View class="flex-1">
          <If when={narrow()}>
            <Back label="对话" />
          </If>
          <View class="flex-row items-center gap-3" style={{ height: 72, paddingHorizontal: padX(), borderBottomWidth: 1, borderColor: token("border") }}>
            <View class="flex-1 gap-1">
              <Text style={{ ...type.title, color: token("foreground") }}>飞书 · Ann</Text>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>工作 PA 回复 · 今天 3 轮</Text>
            </View>
            <Button label="暂停这个对话" kind="secondary" />
          </View>
          <View class="flex-1 flex-row">
            <View class="flex-1">
            <Scroll
              ref={(r: any) => (log = r)}
              class="flex-1"
              contentClass="pt-4 pb-16"
              contentStyle={{ paddingHorizontal: padX() }}
              contentOffset={props.at === "earlier" ? undefined : { y: 1e6 }}
              scrollEventThrottle={100}
              onScroll={(e) => atEnd.set(e.offset.y + e.size.height >= e.contentSize.height - 24)}
            >
              <View onLayout={stick}>
              <Each of={thread}>
                {(e) => (
                  <If when={e().kind !== "day"} else={<DayBreak text={(e() as any).text} />}>
                  <If
                    when={e().kind === "msg"}
                    else={
                      <View class="flex-row items-start gap-3" style={{ paddingLeft: 52, paddingVertical: 4 }}>
                        <View style={{ paddingTop: 3 }}>
                          <Glyph status={(e() as any).status} size={10} />
                        </View>
                        <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                          <Text style={{ ...type.caption, color: token("foreground-secondary") }}>
                            {(e() as any).status === "live" ? `${(e() as any).text} · ${(e() as any).steps} 步 · 已经 ${Math.round((e() as any).ms / 1000)} 秒` : `${(e() as any).text} · ${(e() as any).steps} 步 · ${Math.round((e() as any).ms / 1000)} 秒`}
                          </Text>
                          <If when={(e() as any).status === "live"}>
                            <CallLine tool="crew_status" title="查看「整理三家供应商的报价对比」进度" since="3s" live />
                          </If>
                        </View>
                      </View>
                    }
                  >
                    <View class="flex-row items-start gap-3" style={{ paddingVertical: 10 }}>
                      <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40, paddingTop: 4 }}>{(e() as any).at}</Text>
                      <If when={(e() as any).mine} else={<Mark name="Ann" size={24} />}>
                        <Face tone={toneOf("work")} mood="idle" size={24} />
                      </If>
                      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                        <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground") }}>{(e() as any).from}</Text>
                        <Text style={{ ...type.read, color: token("foreground") }}>{(e() as any).text}</Text>
                      </View>
                    </View>
                  </If>
                  </If>
                )}
              </Each>
              </View>
            </Scroll>
            <If when={!atEnd()}>
            <View class="items-center" style={{ position: "absolute", left: 0, right: 0, bottom: 12 }}>
              <View role="button" onPress={() => log?.scrollTo({ y: 1e6, animated: true })} class="flex-row items-center gap-2 px-3" style={{ height: token("height-control"), borderRadius: token("radius-pill"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border"), boxShadow: floatShadow }}>
                <Glyph status="live" size={10} />
                <Text style={{ ...type.caption, color: token("foreground") }}>跳到最新 · 14:19 正在查任务进度</Text>
              </View>
            </View>
            </If>
            </View>
            <If when={!narrow()}>
            <View class="gap-4" style={{ width: token("width-aside"), padding: 16, borderLeftWidth: 1, borderColor: token("border") }}>
              <Card gap={10} pad={12}>
                <CardHead title="这个对话" />
                <Line icon="streams" text="Ann 的消息都会处理" sub="筛选规则" />
                <Line icon="grants" text="可以直接回 Ann" sub="12 月 18 日你允许的" />
                <Line icon="memory" text="记忆里关于 Ann 9 条" sub="最近：喜欢先看结论" />
                <Line icon="tasks" text="从这里开了 2 个任务" sub="1 个在等你" />
              </Card>
            </View>
            </If>
          </View>
          <View class="flex-row items-center gap-2" style={{ height: 64, paddingHorizontal: padX(), borderTopWidth: 1, borderColor: token("border") }}>
            <TextField placeholder="告诉工作 PA 怎么回（Ann 看不到）…" grow />
            <Button label="告诉它" kind="primary" />
          </View>
        </View>
  );
  return (
    <Shell scope="all" section="streams">
      <If when={narrow()} else={<View class="flex-1 flex-row"><List /><Detail /></View>}>
        <If when={props.pane === "list"} else={<Detail />}>
          <List />
        </If>
      </If>
    </Shell>
  );
}

/** A day break: a hairline with the date on it, so a long log keeps its days. */
function DayBreak(props: { text: string }) {
  return (
    <View class="flex-row items-center gap-3" style={{ paddingTop: 16, paddingBottom: 8 }}>
      <View class="flex-1" style={{ height: 1, backgroundColor: token("border") }} />
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.text}</Text>
      <View class="flex-1" style={{ height: 1, backgroundColor: token("border") }} />
    </View>
  );
}

function Line(props: { icon: "streams" | "grants" | "memory" | "tasks"; text: string; sub: string }) {
  return (
    <View class="flex-row items-start gap-2">
      <View style={{ paddingTop: 1 }}>
        <Icon name={props.icon} size={14} color={token("muted-foreground")} />
      </View>
      <View class="flex-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: token("foreground") }}>{props.text}</Text>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.sub}</Text>
      </View>
    </View>
  );
}
