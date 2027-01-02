import { AskCard, type AskAnswer, type AskOption } from "../../components/activity/AskCard";
import { heldAnswer } from "../../components/activity/heldAnswer";
import { Card } from "../../components/base/Card";
import { token, View } from "nsh";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const options: AskOption[] = [{ label: "允许一次", primary: true, recommended: true }, { label: "这一周都允许" }, { label: "拒绝", stop: true }];
const params = defineParams({
  tone: { type: "select", default: "blue", options: ["green", "blue", "violet", "teal", "rose"] },
  kind: { type: "text", default: "要授权" },
  where: { type: "text", default: "工作 PA · 整理报销" },
  expires: { type: "text", default: "16:00" },
  title: { type: "text", default: "读取邮箱里的发票邮件" },
  detail: { type: "text", default: "只读，范围是上个月的「报销」标签。" },
  free: { type: "boolean", default: false },
  lead: { type: "boolean", default: true },
  compact: { type: "boolean", default: false },
});


const base = { tone: "blue" as const, kind: "要授权", where: "工作 PA · 整理报销", title: "读取邮箱里的发票邮件", options };
const states: { id: string; answer: AskAnswer }[] = [
  { id: "sending", answer: { state: "sending", choice: "允许一次", left: 0.6, seconds: 3 } },
  { id: "running", answer: { state: "running", choice: "允许一次", call: { tool: "mail.search", title: "找上个月「报销」标签下的邮件", since: "2s" } } },
  { id: "done", answer: { state: "done", choice: "允许一次", at: "14:21", note: "读了 12 封，发票都齐了" } },
  { id: "lasting", answer: { state: "done", choice: "这一周都允许", lasting: true, at: "14:21", note: "到 1 月 5 日为止，可以随时收回" } },
  { id: "refused", answer: { state: "done", choice: "拒绝", refused: true, at: "14:21", note: "已告诉它，它不会这样做" } },
  { id: "failed", answer: { state: "failed", choice: "允许一次", at: "14:21", note: "邮箱没响应，什么都没读到" } },
  { id: "expired", answer: { state: "expired", choice: "", at: "16:00" } },
  { id: "elsewhere", answer: { state: "elsewhere", choice: "允许一次", at: "14:19", note: "你在手机上答的" } },
];

/** Click an answer: it is held for 5 s (撤回 undoes it), then runs and reports. */
function Live(props: { free?: boolean }) {
  const flow = heldAnswer({
    refused: (o) => o.label.startsWith("拒绝"),
    send: (o, settle) => {
      if (o.typed) return settle({ state: "done", choice: o.label, at: "刚才", note: "已转告它，它会按你说的再找" });
      if (o.stop || o.label.startsWith("拒绝")) return settle({ state: "done", choice: o.label, refused: true, at: "刚才", note: "已告诉它" });
      settle({ state: "running", choice: o.label, call: { tool: "mail.search", title: "找上个月「报销」标签下的邮件", since: "0s" } });
      setTimeout(() => settle({ state: "done", choice: o.label, lasting: o.label.includes("一周"), at: "刚才", note: "读了 12 封，发票都齐了" }), 1600);
    },
  });
  if (props.free)
    return <AskCard tone="green" kind="要你选" where="生活 PA · 周六晚饭" title="周六晚饭订哪家？" detail="你说想吃清淡些" options={[{ label: "山茶小馆 19:00", recommended: true }, { label: "鹿鸣 18:30" }]} free lead answer={flow.answer()} note={flow.note()} onAnswer={(o) => flow.onAnswer(o)} onUndo={flow.onUndo} />;
  return <AskCard {...base} lead detail="只读，范围是上个月的「报销」标签。" answer={flow.answer()} note={flow.note()} onAnswer={(o) => flow.onAnswer(o)} onUndo={flow.onUndo} />;
}

export default definePage({
  title: "AskCard",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [480, 320], ...params.frame((p) => <Stage><AskCard {...(p as any)} expires={p.expires || undefined} options={options} /></Stage>) },
    {
      id: "states",
      title: "Lead, follower, compact",
      titleZh: "第一张、后面的、紧凑",
      category: "state",
      size: [480, 480],
      render: () => (
        <Stage>
          <AskCard lead tone="blue" kind="要授权" where="工作 PA · 整理报销" expires="16:00" title="读取邮箱里的发票邮件" detail="只读，范围是上个月的「报销」标签。" options={options} />
          <AskCard tone="green" kind="要你选" where="生活 PA · 周五晚饭" title="周五晚上订哪家？" options={[{ label: "山茶小馆 19:00", recommended: true }, { label: "老地方 19:30" }]} free />
          <AskCard compact tone="violet" kind="要确认" where="家务 PA" title="明早 9 点让物业上门？" options={[{ label: "好" }, { label: "改时间" }]} />
        </Stage>
      ),
    },
    {
      id: "answered",
      title: "After the answer: every state",
      titleZh: "答完以后：每种状态",
      category: "state",
      size: [480, 790],
      render: () => (
        <Stage>
          <Card gap={0} pad={16}>
            <Each of={states}>{(x, i) => <View style={{ borderTopWidth: i() ? 1 : 0, borderColor: token("border") }}><AskCard {...base} answer={x().answer} /></View>}</Each>
          </Card>
        </Stage>
      ),
    },
    { id: "undone", title: "Undone: open again", titleZh: "撤回后重新打开", category: "state", size: [480, 240], render: () => <Stage><AskCard {...base} lead detail="只读，范围是上个月的「报销」标签。" note="撤回了「允许一次」，还没发出，可以重新选" /></Stage> },
    { id: "live", title: "Try it: answer, undo, run", titleZh: "试一下：回答、撤回、执行", category: "usage", size: [480, 240], render: () => <Stage><Live /></Stage> },
    { id: "live-free", title: "Try it: answer in your own words", titleZh: "试一下：用自己的话回答", category: "usage", size: [480, 240], render: () => <Stage><Live free /></Stage> },
    {
      id: "worst-case",
      title: "Worst case",
      titleZh: "极端内容",
      category: "content",
      size: [360, 300],
      render: () => (
        <Stage>
          <AskCard lead tone="blue" kind="要授权" where="工作 PA · 把和房东、物业、维修师傅三方的往来整理成时间线" expires="明天 09:00" title="代表你给维修公司的 agent 发一份包含你住址和电话的报修单" detail="对方是第一次联系的 agent；地址和电话只发这一次，不会存到对方那边的通讯录。" options={[...options, { label: "改成只发地址" }]} free />
        </Stage>
      ),
    },
  ],
});
