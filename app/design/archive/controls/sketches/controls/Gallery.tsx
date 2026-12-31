// Every control of the `ui` sketch in each of its states, side by side, as
// nsh's guide asks: the one place where two controls that look alike would show.
import { Text, token, View } from "nsh";

import { Face } from "../../../../../components/agent/Face";
import { Card } from "../../../../../components/base/Card";
import { type } from "../../../../../components/theme";
import { Label, Meta, type Shown, UiActions, UiButton, UiCheckbox, UiChoices, UiField, UiLink, UiRow, UiSwitch, UiTabs, UiTag, UiToggles } from "./ui";

const STATES: Shown[] = ["rest", "hover", "pressed", "focus", "disabled"];
const WORD: Record<Shown, string> = { rest: "平时", hover: "鼠标停着", pressed: "按下", focus: "键盘焦点", disabled: "不可用" };

function Line(p: { name: string; what: string; children: any }) {
  return (
    <View class="flex-row items-start gap-4" style={{ paddingVertical: 12, borderTopWidth: 1, borderColor: token("border") }}>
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

const States = (p: { each: (s: Shown) => any }) => (
  <Each of={STATES}>
    {(s) => (
      <View class="items-start gap-1" style={{ paddingRight: 12 }}>
        {p.each(s())}
        <Text style={{ ...type.micro, color: token("muted-foreground") }}>{WORD[s()]}</Text>
      </View>
    )}
  </Each>
);

export function Gallery() {
  return (
    <View class="flex-1" style={{ backgroundColor: token("background"), padding: 32 }}>
      <Card gap={0}>
        <Text style={{ ...type.title, color: token("foreground"), paddingBottom: 12 }}>B′ 的控件</Text>
        <Line name="主按钮" what="一块里那个按回车就会做的">
          <States each={(s) => <UiButton variant="primary" size="sm" label="保存" state={s} />} />
        </Line>
        <Line name="次要按钮" what="平常的执行">
          <States each={(s) => <UiButton size="sm" label="选一个" state={s} />} />
        </Line>
        <Line name="描边按钮" what="要和旁边的实心按钮分开时">
          <States each={(s) => <UiButton variant="outline" size="sm" label="重新列一次" state={s} />} />
        </Line>
        <Line name="危险按钮" what="停下、移除">
          <States each={(s) => <UiButton variant="danger" size="sm" label="拒绝并停下" state={s} />} />
        </Line>
        <Line name="行尾的操作" what="ghost 按钮，同一件事的放进一条 Toolbar">
          <States each={(s) => <UiActions label="操作" state={s} acts={[{ label: "修改" }, { label: "停用" }, { label: "移除", danger: true }]} />} />
        </Line>
        <Line name="去别处" what="ghost 按钮加画出来的 ›">
          <States each={(s) => <UiButton variant="ghost" size="row" label="任务" go state={s} />} />
          <UiButton variant="ghost" size="row" label="接 MCP 服务器" lead="plus" />
        </Line>
        <Line name="链接" what="只给 app 外面的地址，常驻下划线">
          <UiLink label="https://mcp.example.com/field-notes" href="https://mcp.example.com/field-notes" />
        </Line>
        <Line name="选一个" what="单选：选中的用粗描边">
          <UiChoices label="模型" value="opus" items={[{ id: "auto", label: "默认", note: "跟着运行时" }, { id: "opus", label: "Opus", note: "它的默认" }, { id: "sonnet", label: "Sonnet" }]} />
          <UiChoices label="模型" value="opus" state="focus" items={[{ id: "ask", label: "先问你" }, { id: "go", label: "键盘焦点在这" }]} />
        </Line>
        <Line name="选几个" what="多选：开着的带勾">
          <UiToggles label="给谁用" on={["work"]} items={[{ id: "work", label: "工作 PA", lead: <Face tone="blue" mood="idle" size={18} /> }, { id: "home", label: "生活 PA", lead: <Face tone="green" mood="idle" size={18} /> }]} />
        </Line>
        <Line name="开关" what="选了马上生效的设置">
          <UiSwitch label="通知你" on />
          <UiSwitch label="登录时启动 daemon" on={false} />
          <UiSwitch label="不可用" on state="disabled" />
        </Line>
        <Line name="勾选框" what="表单里单独的一个是或否">
          <UiCheckbox label="带上记忆" on />
          <UiCheckbox label="带上插件" on={false} />
        </Line>
        <Line name="切换视图" what="同一个列表的几种看法">
          <UiTabs label="看哪些" items={["agent 做的", "你做的"]} on={1} />
          <View style={{ marginLeft: 32 }}>
            <UiTabs label="记忆" items={["全部", "它记下的", "你改的", "整理时改的"]} on={0} />
          </View>
        </Line>
        <Line name="输入框" what="小圆角、细边；出错时红边">
          <UiField placeholder="~/work" width={160} />
          <UiField placeholder="~/work" value="~/work/bids" width={160} />
          <UiField placeholder="键盘焦点" width={140} state="focus" />
          <View class="gap-1">
            <UiField placeholder="notes" value="Notes!" width={160} state="wrong" />
            <Meta tone="wrong">用小写字母、数字和 -</Meta>
          </View>
        </Line>
        <Line name="标签" what="只是说明，不能点">
          <UiTag text="接好了" tone="live" />
          <UiTag text="等你" tone="wait" />
          <UiTag text="「供应商年审」" />
        </Line>
        <Line name="能打开的行" what="平时带 ›，鼠标停着整行变灰">
          <View style={{ width: 300 }}>
            <UiRow first press>
              <View class="flex-1 gap-1">
                <Text style={{ ...type.body, color: token("foreground") }}>整理三家供应商的报价对比</Text>
                <Meta>第 3 步：提取供应商 B 的报价</Meta>
              </View>
            </UiRow>
          </View>
          <View style={{ width: 300 }}>
            <UiRow first press state="hover">
              <View class="flex-1 gap-1">
                <Text style={{ ...type.body, color: token("foreground") }}>供应商 C 资质核查</Text>
                <Meta>鼠标停着</Meta>
              </View>
            </UiRow>
          </View>
        </Line>
        <Line name="文字" what="页面说它是什么，不挑灰色">
          <View class="gap-1">
            <Label>字段名 Label</Label>
            <Meta>说明 Meta：会改东西的先问你</Meta>
            <Meta tone="wrong">出错的说明：没接上，HTTP 403</Meta>
          </View>
        </Line>
      </Card>
    </View>
  );
}
