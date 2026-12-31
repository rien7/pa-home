import { signal } from "nsh";
import { Views } from "../../components/base/Views";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

function Pick(props: { items: string[]; first?: number }) {
  const on = signal(props.first ?? 0);
  return <Views label="哪些" items={props.items} on={on()} onChange={(i) => on.set(i)} />;
}

export default definePage({
  title: "Views",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [420, 90], render: () => <Stage><Pick items={["全部", "要你看一眼", "最近改的"]} /></Stage> },
    { id: "two", title: "Two", titleZh: "两种", category: "usage", size: [420, 90], render: () => <Stage card><Pick items={["iPhone", "Android"]} first={1} /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [320, 120], render: () => <Stage><Pick items={["全部", "agent 自己做的", "你让它做的", "从消息平台来的"]} first={3} /></Stage> },
  ],
});
