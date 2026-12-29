import { signal, Text, token } from "nsh";
import { TextField } from "../../components/base/TextField";
import { type } from "../../components/theme";
import { Button } from "../../components/base/Button";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  placeholder: { type: "text", default: "搜索记忆" },
  width: { type: "number", default: 200, min: 120, max: 400 },
  grow: { type: "boolean", default: false },
  small: { type: "boolean", default: false },
  value: { type: "text", default: "" },
  label: { type: "text", default: "" },
});

/** Type, then press Enter or 发送: the line goes into the list above. */
function Compose() {
  const draft = signal("");
  const sent = signal<string[]>([]);
  const send = () => {
    const t = draft().trim();
    if (!t) return;
    sent.update((x) => [...x, t]);
    draft.set("");
  };
  return (
    <Stage card>
      <Each of={sent()}>{(t) => <Text style={{ ...type.body, color: token("foreground") }}>{t()}</Text>}</Each>
      <Stage row gap={8}>
        <TextField grow placeholder="给这个任务补充说明…" value={draft()} onChange={(v) => draft.set(v)} onSubmit={send} />
        <Button label="发送" kind="primary" onPress={send} />
      </Stage>
    </Stage>
  );
}

export default definePage({
  title: "TextField",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 90], ...params.frame((p) => <Stage row><TextField placeholder={p.placeholder} width={p.width} grow={p.grow} small={p.small} value={p.value || undefined} label={p.label || undefined} /></Stage>) },
    { id: "grow", title: "Filling a row", titleZh: "撑满一行", category: "usage", size: [480, 90], render: () => <Stage row card><TextField grow placeholder="搜索联系人、对方的 agent" /></Stage> },
    { id: "compose", title: "A line to the agent (type and send)", titleZh: "给 agent 补一句（可输入、可发送）", category: "usage", size: [480, 200], render: () => <Compose /> },
    { id: "small", title: "Small, beside small buttons", titleZh: "小号，和小按钮并排", category: "style", size: [480, 90], render: () => <Stage row card gap={8}><Button small label="山茶小馆 19:00" /><TextField small grow placeholder="其他想法…" /></Stage> },
    { id: "filled", title: "With text", titleZh: "有内容", category: "state", size: [360, 90], render: () => <Stage row><TextField grow placeholder="其他想法…" value="改到下周，找个能停车的" /></Stage> },
    { id: "lines", title: "Several lines, growing with them", titleZh: "多行，跟着内容长高", category: "state", size: [480, 260], render: () => <Stage card gap={12}><TextField grow lines={3} label="空的" placeholder="做到哪了，下一步是什么" /><TextField grow lines={3} max={4000} label="有内容" placeholder="做到哪了" value={"水电改完，等周四验收\n\n- 下一步：周四下午陪监理看一遍\n- 在等：瓷砖店回复到货时间"} /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 90], render: () => <Stage row><TextField width={160} placeholder="按人、按 agent、按时间搜索全部往来" /></Stage> },
  ],
});
