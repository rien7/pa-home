// One scene for every set of controls: the places where the controls are
// hardest to tell apart today, taken from the real screens and their words
// (现在 等你, 任务 进行中, 日志 你做的, 插件, 设置, a page's head). The
// modules around them (faces, glyphs, meters, cards, type) are the real ones.
import { Text, token, View } from "nsh";

import { Face } from "../../../../../components/agent/Face";
import { Card } from "../../../../../components/base/Card";
import { Field } from "../../../../../components/base/Field";
import { Meter } from "../../../../../components/status/Meter";
import { Glyph } from "../../../../../components/status/Glyph";
import { num, type } from "../../../../../components/theme";
import type { Kit } from "./kit";

const Meta = (p: { children: any }) => <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1 }}>{p.children}</Text>;
const Title = (p: { children: any; strong?: boolean }) => <Text style={{ ...(p.strong ? type.read : type.body), fontWeight: p.strong ? "600" : "400", color: token("foreground"), flexShrink: 1 }}>{p.children}</Text>;
const Mono = (p: { children: any }) => <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{p.children}</Text>;

function AskHead(p: { kind: string; from: string }) {
  return (
    <View class="flex-row items-center gap-2">
      <Face tone="blue" mood="idle" size={18} />
      <Glyph status="waiting" />
      <Text style={{ ...type.caption, fontWeight: "600", color: token("wait") }}>{p.kind}</Text>
      <Meta>{p.from}</Meta>
    </View>
  );
}

function Running(p: { k: Kit; first?: boolean; hover?: boolean; status: "live" | "waiting"; title: string; tag?: string; sub: string; at: string; done: number; of: number }) {
  return (
    <p.k.Row first={p.first} press hover={p.hover}>
      <View style={{ paddingTop: 4 }}>
        <Glyph status={p.status} />
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <View class="flex-row items-center gap-2">
          <Title>{p.title}</Title>
          <If when={p.tag}>{p.k.Tag({ text: p.tag! })}</If>
          <View class="flex-1" />
          <Mono>{p.at}</Mono>
        </View>
        <Meta>{p.sub}</Meta>
        <View class="flex-row items-center gap-2">
          <Meter value={p.done / p.of} width={72} tone={p.status === "waiting" ? "wait" : "live"} track />
          <Mono>{`${p.done}/${p.of}`}</Mono>
        </View>
      </View>
    </p.k.Row>
  );
}

function Did(p: { k: Kit; first?: boolean; at: string; title: string; sub: string; undone?: boolean }) {
  return (
    <p.k.Row first={p.first}>
      <View style={{ width: 40 }}>
        <Mono>{p.at}</Mono>
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: p.undone ? token("muted-foreground") : token("foreground") }}>{p.title}</Text>
        <Meta>{p.sub}</Meta>
      </View>
      <If when={p.undone} else={p.k.Link({ label: "撤销" })}>
        <Meta>撤销了</Meta>
      </If>
    </p.k.Row>
  );
}

export function Scene(p: { k: Kit }) {
  const k = p.k;
  return (
    <View class="flex-1" style={{ backgroundColor: token("background"), padding: 32, gap: 20 }}>
      {/* A page's head: one place to go, two things to do. */}
      <View class="flex-row items-center gap-4">
        <Face tone="blue" mood="working" size={40} />
        <View class="flex-1 gap-1">
          <Text style={{ ...type.title, color: token("foreground") }}>工作 PA</Text>
          <Meta>公司笔记本 · 正在回复：飞书 · Ann · 已经 44 秒</Meta>
        </View>
        {k.PageActs({ acts: [{ label: "它的设置", go: true }, { label: "暂停" }, { label: "移除", danger: true }] })}
      </View>

      <View class="flex-row items-start" style={{ gap: 16 }}>
        <View class="gap-4" style={{ flex: 1, minWidth: 0 }}>
          <Card>
            {k.Head({ title: "等你", count: "2" })}
            <View class="gap-3">
              <AskHead kind="任务的问题" from="任务 · 供应商 C 资质核查" />
              <Title strong>官网的资质页要不要也读？它不在允许的网站里</Title>
              <View class="flex-row flex-wrap items-center gap-2">
                {k.Button({ label: "读 · 推荐", kind: "primary", small: true })}
                {k.Button({ label: "不用，先写结论", small: true })}
                <View class="flex-row items-center gap-2" style={{ flexGrow: 1, flexBasis: 160, minWidth: 0 }}>
                  {k.Field({ placeholder: "其他想法…", small: true })}
                  {k.Button({ label: "发送", small: true })}
                </View>
              </View>
            </View>
            <View style={{ height: 1, backgroundColor: token("border") }} />
            <View class="gap-3">
              <AskHead kind="请你批准" from="和你的对话" />
              <Title>把第 52 周周报发到团队频道</Title>
              <View class="flex-row flex-wrap items-center gap-2">
                {k.Button({ label: "允许一次 · 推荐", small: true })}
                {k.Button({ label: "以后都允许", small: true })}
                {k.Button({ label: "拒绝", small: true })}
                {k.Button({ label: "拒绝并停下", kind: "danger", small: true })}
              </View>
            </View>
          </Card>

          <Card gap={8}>
            {k.Head({ title: "进行中", count: "3", more: "任务", moreGo: true })}
            <View>
              <Running k={k} first status="live" title="整理三家供应商的报价对比" tag="「供应商年审」" sub="第 3 步：提取供应商 B 的报价和条款" at="14:08 起" done={2} of={5} />
              <Running k={k} hover status="waiting" title="供应商 C 资质核查" sub="第 2 步：读 C 官网的资质页 · 鼠标停在这一行" at="14:08 起" done={1} of={4} />
              <Running k={k} status="live" title="把 2025 年的账单归档" sub="第 7 步：归档 9 月的账单" at="11:40 起" done={6} of={9} />
            </View>
          </Card>

          <Card gap={8}>
            {k.Head({ title: "今天", count: "3", right: k.Views({ items: ["agent 做的", "你做的"], on: 1 }) })}
            <View>
              <Did k={k} first at="14:14" title="给「供应商年审」挂上了 tracker" sub="工作 PA" />
              <Did k={k} at="13:47" title="删了一条记忆" sub="生活 PA · 喜欢靠窗的座位" undone />
              <Did k={k} at="11:05" title="改了它的模型、最多几个 worker" sub="工作 PA · Sonnet → Opus" />
            </View>
          </Card>
        </View>

        <View class="gap-4" style={{ flex: 1, minWidth: 0 }}>
          <Card gap={8}>
            {k.Head({ title: "工作 PA 的插件", count: "3", more: "接 MCP 服务器" })}
            <View>
              <k.Row first>
                <View style={{ paddingTop: 4 }}>
                  <Glyph status="done" />
                </View>
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <Title>field-notes</Title>
                  <Meta>有 2 个技能、12 个工具、说明</Meta>
                  <View class="flex-row items-center gap-2">
                    <View class="flex-1" style={{ minWidth: 0 }}>
                      <Meta>web：接好了，9 个工具，用到时会启动</Meta>
                    </View>
                    {k.Link({ label: "退出登录" })}
                  </View>
                  {k.ActLine({ meta: "会改东西的先问你 · 私密", acts: [{ label: "修改" }, { label: "停用" }, { label: "设为公开" }, { label: "移除", danger: true }] })}
                </View>
              </k.Row>
              <k.Row>
                <View style={{ paddingTop: 4 }}>
                  <Glyph status="done" />
                </View>
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <View class="flex-row items-center gap-2">
                    <Title>tracker</Title>
                    {k.Tag({ text: "接好了", tone: "live" })}
                    {k.Tag({ text: "「供应商年审」" })}
                  </View>
                  <Meta>接好了，23 个工具，用到时会启动</Meta>
                  {k.ActLine({ meta: "每次都先问你", acts: [{ label: "修改" }, { label: "停用" }, { label: "移除", danger: true }] })}
                </View>
              </k.Row>
            </View>
          </Card>

          <Card gap={20}>
            {k.Head({ title: "它的设置" })}
            <Field label="给谁用">
              {k.Toggles({ on: ["work"], items: [{ id: "work", label: "工作 PA", lead: <Face tone="blue" mood="idle" size={18} /> }, { id: "home", label: "生活 PA", lead: <Face tone="green" mood="idle" size={18} /> }] })}
            </Field>
            <Field label="模型">
              {k.Choices({ value: "opus", items: [{ id: "auto", label: "默认", note: "跟着运行时" }, { id: "opus", label: "Opus", note: "它的默认" }, { id: "sonnet", label: "Sonnet" }, { id: "haiku", label: "Haiku" }] })}
            </Field>
            <Field label="它要跑命令、改文件时" hint="运行时要跑命令、改文件，它自己觉得该问的，都停下来等你">
              {k.Choices({ value: "ask", items: [{ id: "ask", label: "先问你" }, { id: "go", label: "直接放行" }, { id: "no", label: "一律不许" }] })}
            </Field>
            <Field label="有事等你、额度快用完时">{k.Pick2({ items: ["通知你", "不通知"], on: 0 })}</Field>
            <Field label="工作目录（可不填）">
              <View class="flex-row items-center gap-2">
                {k.Field({ placeholder: "~/work", width: 280 })}
                {k.Button({ label: "选一个" })}
              </View>
            </Field>
            {k.FormEnd({ save: "保存", cancel: "取消" })}
          </Card>
        </View>
      </View>
    </View>
  );
}
