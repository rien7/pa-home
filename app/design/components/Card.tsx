import { Text, token } from "nsh";
import { Card } from "../../components/base/Card";
import { CardHead } from "../../components/base/CardHead";
import { type } from "../../components/theme";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  pad: { type: "number", default: 16, min: 8, max: 32 },
  gap: { type: "number", default: 12, min: 0, max: 24 },
});

export default definePage({
  title: "Card",
  frames: [
    {
      id: "default",
      title: "Default",
      titleZh: "默认",
      category: "style",
      size: [360, 160],
      ...params.frame((p) => (
        <Stage>
          <Card pad={p.pad} gap={p.gap}>
            <CardHead icon="memory" title="记忆" count={3} />
            <Text style={{ ...type.body, color: token("foreground-secondary") }}>它记得的事，按来源分好。</Text>
          </Card>
        </Stage>
      )),
    },
    {
      id: "grow",
      title: "Side by side, growing",
      titleZh: "并排，等分",
      category: "usage",
      size: [560, 160],
      render: () => (
        <Stage row>
          <Card grow={1}>
            <CardHead title="进行中" count={2} />
          </Card>
          <Card grow={1}>
            <CardHead title="接下来" count={4} more="全部" />
          </Card>
        </Stage>
      ),
    },
  ],
});
