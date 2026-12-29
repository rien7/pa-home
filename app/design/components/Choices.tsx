import { signal } from "nsh";
import { Face } from "../../components/agent/Face";
import { type Choice, Choices } from "../../components/base/Choices";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

function Pick(props: { label: string; items: Choice[]; first?: string }) {
  const on = signal<string | null>(props.first ?? null);
  return <Choices label={props.label} items={props.items} value={on()} onChange={(id) => on.set(id)} />;
}
const runtimes = [
  { id: "claude", label: "Claude Code", note: "2.1.296" },
  { id: "codex", label: "Codex", note: "0.162.1" },
];
const tones = (["blue", "green", "violet"] as const).map((t) => ({ id: t, label: { blue: "蓝", green: "绿", violet: "紫" }[t], lead: <Face tone={t} mood="idle" size={20} /> }));

export default definePage({
  title: "Choices",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [420, 90], render: () => <Stage><Pick label="运行时" items={runtimes} first="claude" /></Stage> },
    { id: "none", title: "None picked", titleZh: "还没选", category: "state", size: [420, 90], render: () => <Stage><Pick label="运行时" items={runtimes} /></Stage> },
    { id: "faces", title: "With faces", titleZh: "带脸", category: "usage", size: [420, 90], render: () => <Stage><Pick label="样子" items={tones} first="green" /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 200], render: () => <Stage><Pick label="模型" first="b" items={[{ id: "a", label: "默认", note: "跟着运行时走" }, { id: "b", label: "provider/some-model-with-a-very-long-name-20261229", note: "Some provider" }, { id: "c", label: "small" }]} /></Stage> },
  ],
});
