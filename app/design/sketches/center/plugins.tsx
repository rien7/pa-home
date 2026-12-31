// Plugin pages: where a quiet plugin shows everything. Same parts as Now —
// cards, entries, the status glyphs, the agent's face — and one mark each:
// memory has its versions on a rail, grants a clock running down.
import { Scroll, Text, token, View } from "nsh";

import { Bracket, Button, Card, CardHead, col, cols, Expiry, Face, Glyph, ListRow, num, PageHead, Row, Views, Tag, TextField, type, Versions } from "../../../components";

import { Shell } from "./shell";
import { agents, denied, lasting, memory, type Note, noteHistory, notes, onAnswer, toneOf } from "./state";

function NoteLine(props: { n: Note }) {
  return (
    <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
      <Text style={{ ...type.body, color: token("foreground") }}>{props.n.text}</Text>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${props.n.source} · ${props.n.at}`}</Text>
    </View>
  );
}

export function MemoryPage() {
  const stale = notes.filter((n) => n.finding === "stale");
  const dup = notes.filter((n) => n.finding === "duplicate");
  const m = memory.life;
  return (
    <Shell scope="life" section="memory">
      <Scroll class="flex-1" contentClass="gap-6 px-8 pt-8 pb-10">
        <PageHead title="记忆" sub={`${agents.life.name} · ${m.notes} 条 · ${m.upkeep}`}>
          <TextField placeholder="搜索记忆…" />
          <Button label="记一条" />
        </PageHead>
        <View style={cols()}>
          <View class="gap-4" style={col(1.3)}>
            <Card gap={0}>
              <CardHead title="要你看一眼" count={stale.length + 1} />
              <View class="flex-row items-center gap-2" style={{ paddingTop: 12, paddingBottom: 4 }}>
                <Glyph status="waiting" size={10} />
                <Text style={{ ...type.caption, color: token("wait"), fontWeight: "600" }}>可能过时</Text>
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>90 天没变，也没人确认过</Text>
              </View>
              <Each of={stale}>
                {(n, i) => (
                  <Row first={!i()}>
                    <NoteLine n={n()} />
                    <Button small label="还对" />
                    <Button small label="改" kind="secondary" />
                    <Button small label="删掉" kind="danger" />
                  </Row>
                )}
              </Each>
              <View class="flex-row items-center gap-2" style={{ paddingTop: 16, paddingBottom: 4, borderTopWidth: 1, borderColor: token("border"), marginTop: 4 }}>
                <Glyph status="waiting" size={10} />
                <Text style={{ ...type.caption, color: token("wait"), fontWeight: "600" }}>可能重复</Text>
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>两条说的像是同一件事</Text>
              </View>
              <View style={{ paddingVertical: 10 }}>
                <Bracket
                  actions={
                    <>
                      <Button small label="合并成一条" />
                      <Button small label="不是重复" kind="secondary" />
                    </>
                  }
                >
                  <Each of={dup}>{(n) => <NoteLine n={n()} />}</Each>
                </Bracket>
              </View>
            </Card>
            <Card gap={0}>
              <View class="flex-row items-center gap-3" style={{ paddingBottom: 8 }}>
                <Text class="flex-1" style={{ ...type.body, fontWeight: "600", color: token("foreground"), flexShrink: 0, minWidth: 28 }}>
                  全部
                </Text>
                <Views items={["全部", "你说的", "它记下的", "来自邮件"]} on={0} />
              </View>
              <Each of={notes.filter((n) => !n.finding)}>
                {(n, i) => (
                  <ListRow inCard selected={n().id === "n2"}>
                    <NoteLine n={n()} />
                    <If when={n().versions > 1}>
                      <Tag text={`${n().versions} 版`} />
                    </If>
                  </ListRow>
                )}
              </Each>
              <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 8 }}>{`还有 ${m.notes - notes.length} 条`}</Text>
            </Card>
          </View>
          <View class="gap-4" style={col(1)}>
            <Card gap={12}>
              <Text style={{ ...type.read, fontWeight: "600", color: token("foreground") }}>妈妈生日 3 月 12 日</Text>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>你在昨天改过 · 用在了 1 条提醒：3 月 11 日 提醒你买礼物</Text>
              <View style={{ paddingTop: 4 }}>
                <Versions items={noteHistory} />
              </View>
              <View class="flex-row gap-2">
                <Button small label="改" />
                <Button small label="删掉" kind="danger" />
              </View>
            </Card>
            <Card gap={0}>
              <CardHead title="每天整理" more="设置" />
              <Each of={[
                { at: "今天 03:00", text: "改了 4 行：合并了两条地址，删了一条过期的快递单号" },
                { at: "昨天 03:00", text: "无需改动" },
                { at: "12 月 27 日", text: "改了 1 行：把「下周」换成了具体日期" },
              ]}>
                {(r, i) => (
                  <Row top first={!i()}>
                    <View style={{ paddingTop: 3 }}>
                      <Glyph status="done" size={10} />
                    </View>
                    <View class="flex-1 gap-1">
                      <Text style={{ ...type.body, color: token("foreground") }}>{r().text}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{r().at}</Text>
                    </View>
                  </Row>
                )}
              </Each>
            </Card>
          </View>
        </View>
      </Scroll>
    </Shell>
  );
}

export function GrantsPage() {
  return (
    <Shell scope="all" section="grants">
      <Scroll class="flex-1" contentClass="gap-6 px-8 pt-8 pb-10">
        <PageHead title="授权" sub="两个 agent 能替你做什么，都在这里" />
        <Card gap={0}>
          <CardHead title="答应后才执行" count={onAnswer.length} />
          <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>它们已经准备好，你允许后马上执行；过期就作废，不保留密钥。</Text>
          <Each of={onAnswer}>
            {(x, i) => (
              <Row first={!i()}>
                <Face tone={toneOf(x().agent)} mood="idle" size={24} />
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground") }}>{x().what}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground") }}>
                    <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{x().tool}</Text>
                    {` · ${x().asked} 提出`}
                  </Text>
                </View>
                <Expiry left={x().left} until={x().expires} />
                <Button small label="允许并执行" kind={i() === 0 ? "primary" : "secondary"} />
                <Button small label="拒绝" kind="secondary" />
              </Row>
            )}
          </Each>
        </Card>
        <View style={cols()}>
          <View style={col(1.4)}>
            <Card gap={0}>
              <CardHead title="长期允许" count={lasting.length} />
              <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>扩大权限的请求不会出现在这里：那种每次都要你本人同意。</Text>
              <Each of={lasting}>
                {(g, i) => (
                  <Row first={!i()}>
                    <Face tone={toneOf(g().agent)} mood="idle" size={24} />
                    <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{g().what}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>
                        <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{g().tool}</Text>
                        {` · ${g().since} 起`}
                      </Text>
                    </View>
                    <View class="items-end gap-1" style={{ width: 112 }}>
                      <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{`用过 ${g().used} 次`}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`最近 ${g().last}`}</Text>
                    </View>
                    <Button small label="收回" kind="secondary" />
                  </Row>
                )}
              </Each>
            </Card>
          </View>
          <View style={col(1)}>
            <Card gap={0}>
              <CardHead title="最近拒绝" count={denied.length} />
              <Each of={denied}>
                {(d, i) => (
                  <Row top first={!i()}>
                    <View style={{ paddingTop: 3 }}>
                      <Glyph status="failed" size={10} />
                    </View>
                    <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{d().what}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${d().how} · ${d().at}`}</Text>
                    </View>
                    <Face tone={toneOf(d().agent)} mood="idle" size={16} />
                  </Row>
                )}
              </Each>
            </Card>
          </View>
        </View>
      </Scroll>
    </Shell>
  );
}
