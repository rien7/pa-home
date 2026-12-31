// Every base control side by side, as nsh's design guide asks: the one place
// where two that look alike would show. The real components, at rest, picked
// and disabled; hover, press and focus are seen by using the frame.
import { signal, Text, token, View } from "nsh";

import { Face } from "../../components/agent/Face";
import { Action, Actions, Button } from "../../components/base/Button";
import { Card } from "../../components/base/Card";
import { Checkbox } from "../../components/base/Checkbox";
import { Choices } from "../../components/base/Choices";
import { Row } from "../../components/base/Row";
import { Switch } from "../../components/base/Switch";
import { Tag } from "../../components/base/Tag";
import { TextField } from "../../components/base/TextField";
import { Toggles } from "../../components/base/Toggles";
import { Views } from "../../components/base/Views";
import { Label, Meta } from "../../components/base/Words";
import { type } from "../../components/theme";
import { definePage } from "../seji";

function Line(p: { name: string; what: string; first?: boolean; children: any }) {
  return (
    <View class="flex-row items-start gap-4" style={{ paddingVertical: 12, borderTopWidth: p.first ? 0 : 1, borderColor: token("border") }}>
      <View style={{ width: 150, gap: 2, paddingTop: 4 }}>
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{p.name}</Text>
        <Meta>{p.what}</Meta>
      </View>
      <View class="flex-1 flex-row flex-wrap items-center" style={{ minWidth: 0, gap: 12 }}>
        {p.children}
      </View>
    </View>
  );
}

function Gallery() {
  const pick = signal("claude");
  const many = signal<string[]>(["work"]);
  const view = signal(0);
  const notify = signal(true);
  const quiet = signal(false);
  const memory = signal(true);
  const name = signal("工作 PA");
  return (
    <View class="flex-1" style={{ backgroundColor: token("background"), padding: 24 }}>
      <Card gap={0}>
        <Line first name="Button" what="命令：一条填充的阶梯">
          <Button kind="primary" label="允许一次" />
          <Button label="拒绝" />
          <Button kind="outline" label="换一个" />
          <Button kind="ghost" label="稍后" />
          <Button kind="danger" label="拒绝并停下" />
          <Button disabled kind="primary" label="正在存" />
        </Line>
        <Line name="Button · marks" what="去别处、回去、新建">
          <Button small kind="ghost" go label="它的设置" />
          <Button small kind="ghost" lead="back" label="项目" />
          <Button small lead="plus" label="接 MCP 服务器" />
        </Line>
        <Line name="Actions" what="一件东西的几条命令，一个工具条">
          <Actions edge="start">
            <Action label="修改" />
            <Action label="停用" />
            <Action go label="看对话" />
            <Action label="移除" tone="danger" />
          </Actions>
          <Action tone="strong" label="撤回" />
        </Line>
        <Line name="Choices" what="几个里选一个，都看得见">
          <Choices label="运行时" value={pick()} onChange={(id) => pick.set(id)} items={[{ id: "claude", label: "Claude Code", note: "2.1.296" }, { id: "codex", label: "Codex" }, { id: "pi", label: "Pi" }]} />
        </Line>
        <Line name="Toggles" what="几个里选几个">
          <Toggles
            label="给谁用"
            items={[{ id: "work", label: "工作 PA", lead: <Face tone="blue" mood="idle" size={20} /> }, { id: "life", label: "生活 PA", lead: <Face tone="green" mood="idle" size={20} /> }]}
            on={many()}
            onChange={(id, on) => many.set(on ? [...many(), id] : many().filter((x) => x !== id))}
          />
        </Line>
        <Line name="Views" what="同一张列表的几种看法">
          <Views label="哪些" items={["全部", "要你看一眼", "最近改的"]} on={view()} onChange={(i) => view.set(i)} />
        </Line>
        <Line name="Switch · Checkbox" what="立刻生效的开关；跟着表单走的勾选">
          <Switch label="通知你" on={notify()} onChange={(v) => notify.set(v)} />
          <Switch label="每天" on={quiet()} onChange={(v) => quiet.set(v)} />
          <Switch label="登录时启动" on disabled onChange={() => undefined} />
          <Checkbox label="带上记忆" on={memory()} onChange={(v) => memory.set(v)} />
        </Line>
        <Line name="TextField" what="要打字的地方">
          <TextField label="名字" placeholder="比如：工作 PA" width={200} value={name()} onChange={(v) => name.set(v)} />
          <TextField label="模型" width={200} placeholder="不写就用它默认的" value="" onChange={() => undefined} />
        </Line>
        <Line name="Tag · Meta · Label" what="只是说明，不能按">
          <Tag text="进行中" tone="live" />
          <Tag text="等你" tone="wait" />
          <Label>运行时</Label>
          <Meta>12 月 12 日存的</Meta>
        </Line>
        <Line name="Row" what="能打开的一行">
          <View class="flex-1" style={{ minWidth: 240 }}>
            <Row first onPress={() => undefined}>
              <View class="flex-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground") }}>供应商年审</Text>
                <Meta>工作 PA · 今天 12:20</Meta>
              </View>
            </Row>
          </View>
        </Line>
      </Card>
    </View>
  );
}

export default definePage({
  title: "Controls",
  titleZh: "全部控件",
  description: "Every base control side by side, at rest, picked and disabled, so two that look alike would show here first. Hover, press and focus are seen by using the frame.",
  descriptionZh: "所有基础控件并排：平时、选中、不可用。两个长得像的控件会先在这里露出来。鼠标停着、按下和键盘焦点，在画布上直接操作看。",
  frames: [
    { id: "all", title: "All controls", titleZh: "全部控件", category: "style", size: [1000, 900], render: () => <Gallery /> },
    { id: "all-dark", title: "All controls, dark", titleZh: "全部控件 · 深色", category: "style", size: [1000, 900], colorScheme: "dark", render: () => <Gallery /> },
  ],
});
