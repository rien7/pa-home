// Plugin page · contacts. Shape says what someone is: a circle is a person, a
// rounded square is an agent — ours wear faces, other people's agents wear the
// initial of whom they speak for. The mark here is the turn budget: one cell
// per turn, a notch where you get told, the end where the talk is parked.
import { Scroll, Text, token, View } from "nsh";

import { Budget, Button, Card, CardHead, col, cols, Face, ListRow, Mark, Meter, narrow, num, Row, TextField, type } from "../../../components";

import { Back, padX, Shell } from "./shell";
import { agents, peerLog, people, toneOf } from "./state";

export function ContactsPage(props: { pane?: "list" | "detail" }) {
  const sel = people.find((p) => p.id === "p5")!;
  const groups = [
    { title: "别人的 agent", list: people.filter((p) => p.kind === "agent") },
    { title: "人", list: people.filter((p) => p.kind === "person") },
  ];
  const List = () => (
        <View class="gap-3" style={{ width: narrow() ? undefined : token("width-list"), flex: narrow() ? 1 : undefined, borderRightWidth: narrow() ? 0 : 1, borderColor: token("border"), paddingVertical: 24, paddingHorizontal: 12 }}>
          <View class="flex-row items-center px-2">
            <Text class="flex-1" style={{ ...type.title, color: token("foreground") }}>
              联系人
            </Text>
            <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{people.length}</Text>
          </View>
          <View class="px-2">
            <TextField placeholder="搜索联系人…" grow />
          </View>
          <Each of={groups}>
            {(g) => (
              <View class="gap-1">
                <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 }}>{g().title}</Text>
                <Each of={g().list}>
                  {(p) => (
                    <ListRow fixed selected={p().id === sel.id}>
                      <Mark name={p().of ?? p().name} agent={p().kind === "agent"} />
                      <View class="flex-1" style={{ minWidth: 0 }}>
                        <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{p().name}</Text>
                        <Text style={{ ...type.caption, color: p().parked ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{p().parked ? `已暂停 · ${p().via}` : `${p().via} · ${p().last}`}</Text>
                      </View>
                      <If when={p().budget}>
                        <Meter value={p().budget![0] / p().budget![1]} tone={p().budget![0] >= p().budget![1] ? "wait" : "plain"} />
                      </If>
                      <Face tone={toneOf(p().agent)} mood="idle" size={16} />
                    </ListRow>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>

  );
  const Detail = () => (
        <Scroll class="flex-1" contentClass="gap-4 pt-6 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
          <View class="flex-row flex-wrap items-center gap-4">
            <Mark name={sel.of!} agent size={48} />
            <View class="gap-1" style={{ flexGrow: 1, flexBasis: 200 }}>
              <Text style={{ ...type.title, color: token("foreground") }}>{sel.name}</Text>
              <View class="flex-row items-center gap-2">
                <Text style={{ ...type.body, color: token("muted-foreground") }}>{`${sel.of}的 agent · ${sel.via} ·`}</Text>
                <Face tone={toneOf(sel.agent)} mood="parked" size={16} />
                <Text style={{ ...type.body, color: token("muted-foreground") }}>{`${agents[sel.agent].name} 负责`}</Text>
              </View>
            </View>
            <View class="flex-row items-center gap-2">
              <Button label="停止对接" kind="secondary" />
              <Button label="让它继续" kind="primary" />
            </View>
          </View>

          <Card gap={12}>
            <CardHead title="今天的轮数" count={`${sel.budget![0]}/${sel.budget![1]}`} />
            <Budget used={sel.budget![0]} limit={sel.budget![1]} notice={30} />
            <Text style={{ ...type.body, color: token("foreground-secondary") }}>{`${sel.parked} 用完后暂停，已经 6 小时没回它。每一轮是${agents[sel.agent].name} 的一次回复；让它继续会再给 30 轮。`}</Text>
          </Card>

          <View style={cols(1100)}>
            <View style={col(1.4, 1100)}>
              <Card gap={0}>
                <CardHead title="最后几轮" more="看全部对话" />
                <Each of={peerLog}>
                  {(e, i) => (
                    <Row top first={!i()}>
                      <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40, paddingTop: 2 }}>{e().at}</Text>
                      <If when={e().who === "us"} else={<Mark name={sel.of!} agent size={20} />}>
                        <Face tone={toneOf(sel.agent)} mood="idle" size={20} />
                      </If>
                      <Text class="flex-1" style={{ ...type.body, color: i() === peerLog.length - 1 ? token("muted-foreground") : token("foreground") }}>
                        {e().text}
                      </Text>
                    </Row>
                  )}
                </Each>
              </Card>
            </View>
            <View class="gap-4" style={col(1, 1100)}>
              <Card gap={8}>
                <CardHead title="它停在这件事上" />
                <Text style={{ ...type.read, color: token("foreground") }}>房东问下季度房租能不能提前到 25 号转</Text>
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>生活 PA 不能替你答应付款时间，让它继续后会来问你。</Text>
              </Card>
              <Card gap={0}>
                <CardHead title="记忆里关于它" count={sel.notes} more="记忆" />
                <Each of={["替房东处理维修和房租的事", "只在 Telegram 上联系，不接电话"]}>
                  {(n, i) => (
                    <Row first={!i()}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{n()}</Text>
                    </Row>
                  )}
                </Each>
              </Card>
            </View>
          </View>
        </Scroll>
  );
  return (
    <Shell scope="all" section="contacts">
      <If when={narrow()} else={<View class="flex-1 flex-row"><List /><Detail /></View>}>
        <If when={props.pane === "list"} else={<View class="flex-1"><Back label="联系人" /><Detail /></View>}>
          <List />
        </If>
      </If>
    </Shell>
  );
}

