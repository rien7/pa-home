import { signal } from "nsh";
import { Checkbox } from "../../components/base/Checkbox";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

function Box(props: { label: string; first?: boolean }) {
  const on = signal(props.first ?? true);
  return <Checkbox label={props.label} on={on()} onChange={(v) => on.set(v)} />;
}

export default definePage({
  title: "Checkbox",
  frames: [
    { id: "default", title: "Checked and not", titleZh: "勾上和没勾", category: "state", size: [360, 110], render: () => <Stage card><Box label="带上记忆" /><Box label="带上插件" first={false} /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [280, 110], render: () => <Stage card><Box label="带上插件 notes、calendar 和 mail，填过的值不带" /></Stage> },
  ],
});
