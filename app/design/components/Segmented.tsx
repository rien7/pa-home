import { signal } from "nsh";
import { Segmented } from "../../components/base/Segmented";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

function Live(props: { items: string[] }) {
  const on = signal(0);
  return <Segmented items={props.items} on={on()} onChange={(i) => on.set(i)} />;
}

export default definePage({
  title: "Segmented",
  frames: [
    { id: "default", title: "Default (click to switch)", titleZh: "默认（可点）", category: "state", size: [360, 90], render: () => <Stage row card><Live items={["今天", "本周", "全部"]} /></Stage> },
    {
      id: "selected",
      title: "Each selected",
      titleZh: "每一项选中",
      category: "state",
      size: [360, 180],
      render: () => (
        <Stage card>
          <Segmented items={["今天", "本周", "全部"]} on={0} />
          <Segmented items={["今天", "本周", "全部"]} on={1} />
          <Segmented items={["今天", "本周", "全部"]} on={2} />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 90], render: () => <Stage row card><Segmented items={["全部", "只看需要我决定的", "失败", "已撤回"]} on={1} /></Stage> },
  ],
});
