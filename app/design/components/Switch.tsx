import { signal } from "nsh";
import { Switch } from "../../components/base/Switch";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

function On(props: { label: string; first?: boolean; disabled?: boolean }) {
  const on = signal(props.first ?? true);
  return <Switch label={props.label} on={on()} onChange={(v) => on.set(v)} disabled={props.disabled} />;
}

export default definePage({
  title: "Switch",
  frames: [
    { id: "default", title: "On and off", titleZh: "开和关", category: "state", size: [360, 110], render: () => <Stage card><On label="通知你" /><On label="登录时启动" first={false} /></Stage> },
    { id: "disabled", title: "Disabled", titleZh: "不能按", category: "state", size: [360, 90], render: () => <Stage card><On label="每天" disabled /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [280, 110], render: () => <Stage card><On label="只在你没看着应用的时候弹出通知，应用要开着" /></Stage> },
  ],
});
