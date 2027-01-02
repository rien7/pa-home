import { AgentCard, type AgentTag } from "../../components/agent/AgentCard";
import { type DayMark } from "../../components/status/DayStrip";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const marks: DayMark[] = [
  { at: "09:12", status: "done" },
  { at: "10:05", status: "done" },
  { at: "13:50", status: "waiting" },
  { at: "14:08", status: "done" },
  { at: "15:00", status: "planned" },
];
const tags: AgentTag[] = [{ text: "2 个 worker", tone: "live" }, { text: "15:00 跟进供应商的回信" }, { text: "邮件 · 行业周刊 被筛选挡下" }];
const params = defineParams({
  name: { type: "text", default: "工作 PA" },
  tone: { type: "select", default: "blue", options: ["green", "blue", "violet", "teal", "rose"] },
  mood: { type: "select", default: "working", options: ["idle", "thinking", "working", "offline", "parked"] },
  status: { type: "text", default: "正在回复：Ann 在飞书问报价进度 · 1 分钟" },
  waiting: { type: "number", default: 3, min: 0, max: 20 },
});
const call = { tool: "read_mail", title: "读取「项目往来」第 15 封", since: "8s" };

export default definePage({
  title: "AgentCard",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [520, 260], ...params.frame((p) => <Stage><AgentCard {...(p as any)} call={call} tags={tags} marks={marks} now="14:20" since="07:40" /></Stage>) },
    {
      id: "pair",
      title: "Two agents side by side",
      titleZh: "两个 agent 并排",
      category: "usage",
      size: [1000, 260],
      render: () => (
        <Stage row>
          <AgentCard name="工作 PA" tone="blue" mood="working" status="正在回复：Ann 在飞书问报价进度 · 1 分钟" waiting={3} call={call} tags={tags} marks={marks} now="14:20" since="07:40" />
          <AgentCard name="生活 PA" tone="green" mood="idle" status="没在回复谁 · 后台 1 件事" waiting={2} tags={[{ text: "后台：比较周末去杭州的高铁", tone: "live" }, { text: "18:30 提醒：取干洗的衣服" }]} marks={marks.slice(1)} now="14:20" since="07:40" />
        </Stage>
      ),
    },
    {
      id: "states",
      title: "Idle, offline, nothing today",
      titleZh: "空闲、离线、今天还没做事",
      category: "state",
      size: [1000, 260],
      render: () => (
        <Stage row>
          <AgentCard name="生活 PA" tone="green" mood="offline" status="Claude Code 没登录" fix={{ label: "去登录" }} call={call} tags={[{ text: "后台：比较周末去杭州的高铁", tone: "live" }]} marks={marks} now="14:20" since="07:40" />
          <AgentCard name="家务 PA" tone="violet" mood="idle" status="空闲" marks={[]} now="07:15" />
        </Stage>
      ),
    },
    {
      id: "worst-case",
      title: "Worst case",
      titleZh: "极端内容",
      category: "content",
      size: [360, 340],
      render: () => (
        <Stage>
          <AgentCard name="家里所有设备和账单的管家 PA" tone="violet" mood="working" status="正在回复：房东的助手问下季度房租能不能提前到 25 号转，以及热水器维修的上门时间 · 12 分钟" waiting={14} call={{ tool: "files.read_many_documents", title: "读取全部合同和补充协议", since: "1 分 40 秒" }} tags={[...tags, { text: "Telegram · 房东的助手 被额度挡下" }, { text: "明天 09:00 周会" }]} marks={marks} now="14:20" since="07:40" />
        </Stage>
      ),
    },
  ],
});
