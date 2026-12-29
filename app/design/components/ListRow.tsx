import { Text, token, View } from "nsh";
import { Face } from "../../components/agent/Face";
import { Mark } from "../../components/agent/Mark";
import { Card } from "../../components/base/Card";
import { ListRow } from "../../components/base/ListRow";
import { Glyph } from "../../components/status/Glyph";
import { num, type } from "../../components/theme";
import { definePage, defineParams } from "../seji";

const params = defineParams({
  selected: { type: "boolean", default: false },
  inCard: { type: "boolean", default: false },
  fixed: { type: "boolean", default: false },
});

const Person = (props: { name: string; sub: string; agent?: boolean }) => (
  <>
    <Mark name={props.name} agent={props.agent} />
    <View class="flex-1" style={{ minWidth: 0 }}>
      <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{props.name}</Text>
      <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{props.sub}</Text>
    </View>
    <Face tone="green" mood="idle" size={16} />
  </>
);
const pane = (children: any) => <View class="flex-1 p-3" style={{ backgroundColor: token("sidebar") }}>{children}</View>;

export default definePage({
  title: "ListRow",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 100], ...params.frame((p) => pane(<ListRow selected={p.selected} inCard={p.inCard} fixed={p.fixed}><Person name="林夏" sub="微信 · 昨天" /></ListRow>)) },
    {
      id: "pane",
      title: "On a pane: selected is lifted",
      titleZh: "在侧栏上：选中是抬起的卡片",
      category: "state",
      size: [360, 220],
      render: () =>
        pane(
          <View class="gap-1">
            <ListRow fixed selected><Person name="林夏" sub="微信 · 昨天" /></ListRow>
            <ListRow fixed><Person name="Ada 的助理" sub="邮件 · 3 天前" agent /></ListRow>
            <ListRow fixed><Person name="物业" sub="电话 · 上周" /></ListRow>
          </View>,
        ),
    },
    {
      id: "card",
      title: "In a card: selected is a tint",
      titleZh: "在卡片里：选中是底色",
      category: "state",
      size: [420, 200],
      render: () => (
        <View class="flex-1 p-4" style={{ backgroundColor: token("background") }}>
          <Card pad={8} gap={0}>
            <Each of={["14:19", "13:52", "11:40"]}>
              {(t, i) => (
                <ListRow fixed inCard selected={i() === 0}>
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40 }}>{t()}</Text>
                  <Glyph status={i() === 0 ? "live" : "done"} />
                  <Text style={{ ...type.body, color: token("foreground"), flexShrink: 1, numberOfLines: 1 }}>{i() === 0 ? "在回复林夏" : "回复了物业"}</Text>
                </ListRow>
              )}
            </Each>
          </Card>
        </View>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [280, 100], render: () => pane(<ListRow fixed selected><Person name="维修公司的预约助理（第一次联系）" sub="邮件 · 代表你发了报修单，等对方确认上门时间" agent /></ListRow>) },
  ],
});
