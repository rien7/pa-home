import { Text, token, View } from "nsh";
import { Rail } from "../../components/status/Rail";
import { type } from "../../components/theme";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  node: { type: "select", default: "done", options: ["live", "waiting", "planned", "done", "failed", "held", "current", "past"] },
  top: { type: "boolean", default: true },
  bottom: { type: "boolean", default: true },
});
const day = [
  { node: "done", text: "07:20 查了维修师傅的评价" },
  { node: "failed", text: "09:30 整理发票，少了 3 张" },
  { node: "live", text: "现在 在归档账单" },
  { node: "planned", text: "18:30 提醒你取衣服" },
] as const;

export default definePage({
  title: "Rail",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [200, 120], ...params.frame((p) => <Stage row card><View style={{ height: 64 }}><Rail node={p.node as any} top={p.top} bottom={p.bottom} /></View></Stage>) },
    {
      id: "timeline",
      title: "A day on a rail",
      titleZh: "一天的时间线",
      category: "usage",
      size: [360, 220],
      render: () => (
        <Stage card gap={0}>
          <Each of={[...day]}>
            {(d, i) => (
              <View class="flex-row gap-3">
                <Rail node={d().node} top={i() > 0} bottom={i() < day.length - 1} />
                <Text style={{ ...type.body, color: token("foreground"), paddingVertical: 8 }}>{d().text}</Text>
              </View>
            )}
          </Each>
        </Stage>
      ),
    },
  ],
});
