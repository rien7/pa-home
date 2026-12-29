// Plugin page · journal. Every turn an agent took: why it woke, what it did,
// how it ended, how long, how much. The marks: the day strip per agent for
// rhythm, a length bar per turn, and a selected turn's steps on a rail. Answers
// you gave ran as held calls, not turns: they are not lines here.
import { Scroll, Text, token, View } from "nsh";

import { Button, Card, DayStrip, Face, Glyph, Icon, ListRow, Meter, narrow, num, PageHead, Segmented, type } from "../../../components";

import { dayMarks } from "./home";
import { Back, padX, Shell } from "./shell";
import { type AgentId, agents, type Scene, toneOf, turnDetail, turnTokens, usual } from "./state";

/** `scene`: which moment to show (default the usual one). */
export function JournalPage(props: { pane?: "list" | "detail"; scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const turns = sc().turns;
  const totalS = Math.round(turns.reduce((n, t) => n + t.ms, 0) / 1000);
  const maxMs = Math.max(...turns.map((t) => t.ms));
  const tokens = turns.reduce((n, t) => n + parseFloat(turnTokens[t.at] ?? "0"), 0);
  const d = turnDetail;
  const List = () => (
        <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
          <PageHead title="日志" sub={`今天 ${turns.length} 轮 · 共 ${Math.floor(totalS / 60)} 分 ${totalS % 60} 秒 · 用量约 ${tokens.toFixed(1)} 万 tokens`}>
            <Segmented items={["全部", "没做成", "等你", "例行"]} on={0} />
          </PageHead>
          <Card gap={12}>
            <Each of={["work", "life"] as AgentId[]}>
              {(a, i) => (
                <View class="flex-row items-start gap-3">
                  <View class="flex-row items-center gap-2" style={{ width: 88, paddingTop: 2 }}>
                    <Face tone={toneOf(a())} mood="idle" size={16} />
                    <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{agents[a()].name}</Text>
                  </View>
                  <View class="flex-1">
                    <DayStrip marks={dayMarks(a(), { ...sc(), answers: [] }).filter((m) => m.status !== "planned")} now={sc().clock.time} from={6} to={18} labels={i() === 1} />
                  </View>
                </View>
              )}
            </Each>
          </Card>
          <Card gap={0} pad={8}>
            <Each of={turns}>
              {(t) => (
                <ListRow fixed inCard selected={t().at === d.at}>
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40 }}>{t().at}</Text>
                  <Glyph status={t().outcome} />
                  <Face tone={toneOf(t().agent)} mood="idle" size={16} />
                  <View class="flex-1" style={{ minWidth: 0 }}>
                    <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{t().result}</Text>
                    <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{t().reason}</Text>
                  </View>
                  <If when={!narrow()}>
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 36, textAlign: "right" }}>{`${t().steps} 步`}</Text>
                  </If>
                  <Meter track={false} width={narrow() ? 32 : 64} value={t().ms / maxMs} tone={t().outcome === "failed" ? "failed" : t().outcome === "live" ? "live" : t().outcome === "waiting" ? "wait" : "muted"} />
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 32, textAlign: "right" }}>{`${Math.round(t().ms / 1000)}s`}</Text>
                </ListRow>
              )}
            </Each>
          </Card>
        </Scroll>
  );
  const Detail = () => (

        <Scroll style={{ width: narrow() ? undefined : token("width-inspector"), flex: narrow() ? 1 : undefined, borderLeftWidth: narrow() ? 0 : 1, borderColor: token("border"), backgroundColor: token("card") }} contentClass="gap-5 px-6 pt-8 pb-10">
          <View class="gap-2">
            <View class="flex-row items-center gap-2">
              <Glyph status={d.outcome} />
              <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{`${d.at} · 完成`}</Text>
              <View class="flex-1" />
              <Face tone={toneOf(d.agent)} mood="idle" size={20} />
            </View>
            <Text style={{ ...type.title, color: token("foreground") }}>{d.reason}</Text>
            <Text style={{ ...type.body, color: token("muted-foreground") }}>{`来自 ${d.stream} · ${d.steps.length} 步 · ${d.ms / 1000} 秒 · 用量 ${d.tokens} tokens`}</Text>
          </View>
          <View class="gap-2">
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>每一步</Text>
            <Each of={d.steps}>
              {(s, i) => (
                <View class="flex-row gap-3">
                  <View class="items-center" style={{ width: 10 }}>
                    <View style={{ height: 4 }} />
                    <Glyph status="done" size={10} />
                    <If when={i() < d.steps.length - 1}>
                      <View class="flex-1" style={{ width: 1, backgroundColor: token("border"), marginTop: 2 }} />
                    </If>
                  </View>
                  <View class="flex-1 gap-1" style={{ paddingBottom: 12, minWidth: 0 }}>
                    <View class="flex-row items-center gap-2">
                      <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{s().tool}</Text>
                      <View class="flex-1" />
                      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{s().at}</Text>
                    </View>
                    <Text style={{ ...type.body, color: token("foreground") }}>{s().text}</Text>
                  </View>
                </View>
              )}
            </Each>
          </View>
          <View class="gap-3">
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>留下了</Text>
            <Each of={d.left}>
              {(l) => (
                <View class="flex-row items-center gap-2">
                  <Icon name={l().icon} size={14} color={token("muted-foreground")} />
                  <Text style={{ ...type.body, color: token("foreground") }}>{l().text}</Text>
                </View>
              )}
            </Each>
          </View>
          <View class="flex-row gap-2">
            <Button small label="看对话" />
            <Button small label="看任务" />
          </View>
        </Scroll>
  );
  return (
    <Shell scope="all" section="journal" scene={sc()}>
      <If when={narrow()} else={<View class="flex-1 flex-row"><List /><Detail /></View>}>
        <If when={props.pane === "list"} else={<View class="flex-1"><Back label="日志" /><Detail /></View>}>
          <List />
        </If>
      </If>
    </Shell>
  );
}
