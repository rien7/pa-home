import { Text, token, View } from "nsh";
import { Button } from "../../components/base/Button";
import { Bracket } from "../../components/status/Bracket";
import { type } from "../../components/theme";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const Note = (props: { text: string; sub: string }) => (
  <View class="gap-1">
    <Text style={{ ...type.body, color: token("foreground") }}>{props.text}</Text>
    <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.sub}</Text>
  </View>
);

export default definePage({
  title: "Bracket",
  frames: [
    {
      id: "default",
      title: "Default",
      titleZh: "默认",
      category: "usage",
      size: [520, 140],
      render: () => (
        <Stage card>
          <Bracket actions={<><Button small label="合并成一条" /><Button small label="不是重复" kind="secondary" /></>}>
            <Note text="对花生过敏" sub="你说的 · 11 月 2 日" />
            <Note text="不吃花生" sub="它记下的 · 12 月 1 日" />
          </Bracket>
        </Stage>
      ),
    },
    {
      id: "no-actions",
      title: "Without actions",
      titleZh: "没有操作",
      category: "state",
      size: [360, 140],
      render: () => (
        <Stage card>
          <Bracket>
            <Note text="家里 Wi-Fi 密码在冰箱上" sub="你说的 · 10 月" />
            <Note text="Wi-Fi 密码贴在冰箱门" sub="它记下的 · 12 月" />
          </Bracket>
        </Stage>
      ),
    },
  ],
});
