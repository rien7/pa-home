import { signal } from "nsh";
import { Face } from "../../components/agent/Face";
import type { Choice } from "../../components/base/Choices";
import { Toggles } from "../../components/base/Toggles";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

function Pick(props: { label: string; items: Choice[]; first?: string[] }) {
  const on = signal<string[]>(props.first ?? []);
  return <Toggles label={props.label} items={props.items} on={on()} onChange={(id, is) => on.set(is ? [...on(), id] : on().filter((x) => x !== id))} />;
}
const agents = [
  { id: "work", label: "工作 PA", lead: <Face tone="blue" mood="idle" size={20} /> },
  { id: "life", label: "生活 PA", lead: <Face tone="green" mood="idle" size={20} /> },
];

export default definePage({
  title: "Toggles",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [420, 90], render: () => <Stage><Pick label="给谁用" items={agents} first={["work"]} /></Stage> },
    { id: "none", title: "None on", titleZh: "一个都没开", category: "state", size: [420, 90], render: () => <Stage><Pick label="给谁用" items={agents} /></Stage> },
    { id: "all", title: "All on", titleZh: "都开着", category: "state", size: [420, 90], render: () => <Stage><Pick label="给谁用" items={agents} first={["work", "life"]} /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 200], render: () => <Stage><Pick label="给谁用" first={["b"]} items={[{ id: "a", label: "小" }, { id: "b", label: "一个名字特别特别特别特别特别特别长的 agent" }, ...agents]} /></Stage> },
  ],
});
