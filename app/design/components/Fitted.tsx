import { Text, token, View } from "nsh";

import { Card, Fitted, Glyph, num, Row, type } from "../../components";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const rows = [
  { title: "整理三家供应商的报价对比", line: "正在读供应商 C 的 PDF", at: "14:07 起" },
  { title: "周报草稿", line: "写完了，等你看一眼", at: "13:20–13:58" },
];

/** The same rows, as each width has them. */
const List = () => (
  <Fitted>
    {(wide) => (
      <Card gap={0}>
        <Each of={rows}>
          {(r, i) => (
            <Row first={i() === 0} top>
              <View style={{ paddingTop: 3 }}>
                <Glyph status="live" />
              </View>
              <If
                when={wide()}
                else={
                  <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                    <View class="flex-row items-center gap-2">
                      <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{r().title}</Text>
                      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{r().at}</Text>
                    </View>
                    <Text style={{ ...type.caption, color: token("muted-foreground") }}>{r().line}</Text>
                  </View>
                }
              >
                <Text style={{ ...type.body, color: token("foreground"), width: 240, numberOfLines: 1 }}>{r().title}</Text>
                <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground") }}>{r().line}</Text>
                <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{r().at}</Text>
              </If>
            </Row>
          )}
        </Each>
      </Card>
    )}
  </Fitted>
);

export default definePage({
  title: "Fitted",
  frames: [
    { id: "default", title: "With 720pt of its own: columns", titleZh: "自己有 720pt：分列", category: "state", size: [800, 160], render: () => <Stage><List /></Stage> },
    { id: "beside", title: "Beside a detail pane: lines", titleZh: "旁边开着详情栏：分行", category: "state", size: [1000, 180], render: () => <Stage><View class="flex-row gap-4"><View class="flex-1"><List /></View><View style={{ width: token("width-inspector"), backgroundColor: token("muted"), borderRadius: token("radius") }} /></View></Stage> },
    { id: "narrow", title: "Narrow", titleZh: "窄窗口", category: "state", size: [390, 180], render: () => <Stage><List /></Stage> },
  ],
});
