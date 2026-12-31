import { fixedDesk } from "../../data/desk";
import { actions, memory, messages, models, usual } from "../../data/fixture";
import { type Nav, Root } from "../../screens/Root";
import { Hub, HubPhone, InShell, Tabbed } from "../sketches/agent/page";
import { definePage } from "../seji";

/** The app itself, at one of its pages. */
const app = (nav: Nav) => ({ component: () => <Root desk={fixedDesk(usual, messages, memory, models, null, actions)} nav={nav} /> });

const A = { section: "A · One page of rows", sectionZh: "A · 一页，一行一样" };
const C = { section: "C · The faces at the top lead to each agent", sectionZh: "C · 顶上的脸是去 agent 的入口" };
const D = { section: "D · Its day; its settings at the top right", sectionZh: "D · 只放当天状态，设置收到右上角" };
const E = { section: "E · 记录, from its page", sectionZh: "E · 记录，从 agent 页进" };
const B = { section: "B · Tabs, settings in place", sectionZh: "B · 分页签，设置就地改" };

export default definePage({
  title: "An agent's own page",
  titleZh: "agent 自己的页面",
  description: "Everything that is one agent's, in one place. Today it is spread over Now (its settings, pause, remove), Plugins, Contacts (its messengers), Reminders (its rules and what it watches), Memory (who it is, its todos) and Grants; its settings are reached only from a button on Now.",
  descriptionZh: "一个 agent 的东西收在一处。现在它散在：现在（它的设置、暂停、移除只在那里）、插件、联系人（它的消息平台）、提醒（它的规则和关注）、记忆（它是谁、它的待办）、授权；它的设置只能从「现在」上的一个按钮进去。",
  exploration: {
    goal: "One place to answer: what is this agent, how does it work, what is it connected to, what does it watch, what does it keep.",
    goalZh: "一处回答：它是谁、怎么干活、接了什么、看着什么、记着什么。",
  },
  frames: [
    {
      id: "hub",
      title: "A · Desktop",
      titleZh: "A · 桌面",
      size: [1280, 1000],
      ...A,
      summary: "Each fact one row with how it stands; a row opens where it is changed (the form, the plugin page, the messenger…). Tags only where something waits.",
      summaryZh: "每样一行，写着现在怎样；点开去改它的地方（设置表单、插件页、消息平台…）。只有等你处理的才有标记。",
      component: () => (
        <InShell>
          <Hub />
        </InShell>
      ),
    },
    { id: "hub-phone", title: "A · Phone", titleZh: "A · 手机", size: [390, 1500], idiom: "phone", ...A, summary: "The same blocks as grouped lists; pause, copy and remove at the foot.", summaryZh: "同样几块，成系统的分组列表；暂停、照着建、移除在屏底。", component: () => <HubPhone /> },
    {
      id: "tabs-settings",
      title: "B · Settings tab",
      titleZh: "B · 设置页签",
      size: [1280, 1300],
      ...B,
      summary: "今天 is Now picked on it; 设置 is today's form, edited in place; 接上的 and 记着的 are the hub's other blocks.",
      summaryZh: "「今天」就是现在选了它的那页；「设置」是现有的表单，就地改；「接上的」「记着的」是 A 的另几块。",
      component: () => (
        <InShell>
          <Tabbed tab={1} />
        </InShell>
      ),
    },
    {
      id: "tabs-linked",
      title: "B · Connected tab",
      titleZh: "B · 接上的页签",
      size: [1280, 900],
      ...B,
      component: () => (
        <InShell>
          <Tabbed tab={2} />
        </InShell>
      ),
    },
    {
      id: "strip-now",
      title: "C · Now, for all of them",
      titleZh: "C · 现在，只有全部",
      size: [1280, 900],
      ...C,
      summary: "现在 no longer narrows to one agent; nothing in the strip is picked. The real screen.",
      summaryZh: "「现在」不再按 agent 筛；顶上的脸都没选中。真实页面。",
      ...app({ section: "now", scope: "all" }),
    },
    { id: "strip-now-phone", title: "C · Phone: Now", titleZh: "C · 手机：现在", size: [390, 844], idiom: "phone", ...C, summary: "No menu at the top right: an agent's card on 现在 opens its page.", summaryZh: "右上角没有选人的菜单：点「现在」里的 agent 进它的页面。", ...app({ section: "now", scope: "all" }) },
    {
      id: "focus",
      title: "D · Its page",
      titleZh: "D · 它的页面",
      size: [1280, 1250],
      ...D,
      summary: "Ranked by weight: what waits, under way, upcoming and recent in one small card, and configuration problems only while there are some. Its record and its settings are the two icons on its card. The real screen.",
      summaryZh: "按轻重排：等你、进行中，即将和最近合成一张小卡，配置问题有才显示。记录和设置是卡片右上的两个图标。真实页面。",
      ...app({ section: "now", scope: "work" }),
    },
    {
      id: "focus-settings",
      title: "D · Its settings",
      titleZh: "D · 设置",
      size: [1280, 1000],
      ...D,
      summary: "All that is its as rows that say how each stands; what is done to it as a whole (pause, copy, template, move, remove) last and quiet. The real screen.",
      summaryZh: "运行、连接、触发、记忆与授权，每行显示当前状态；暂停、复制、存为模板、迁移、移除放在最后的「管理」。真实页面。",
      ...app({ section: "self", scope: "work" }),
    },
    { id: "focus-phone", title: "D · Phone: its page", titleZh: "D · 手机：它的页面", size: [390, 844], idiom: "phone", ...D, ...app({ section: "now", scope: "work" }) },
    { id: "focus-settings-phone", title: "D · Phone: its settings", titleZh: "D · 手机：设置", size: [390, 844], idiom: "phone", ...D, ...app({ section: "self", scope: "work" }) },
    {
      id: "records-activity",
      title: "E · Records: activity",
      titleZh: "E · 记录：活动",
      size: [1280, 1100],
      ...E,
      summary: "Turns, the messages each sent (inside it) and the owner's actions in one timeline; a filter narrows it. The picked turn beside it: input, steps, output; titled by where it replied when what came of it is the message. Steps show tool, time and summary: the protocol has no arguments or results yet. The real screen.",
      summaryZh: "轮次、每轮发出的消息和你的操作合成一条时间线，上方筛选。右侧是选中的一轮：输入、步骤、输出；结果就是发出的消息时，标题写回复给谁。步骤只有工具、耗时和摘要：协议里还没有参数和结果。真实页面。",
      ...app({ section: "record", scope: "work" }),
    },
    { id: "records-sent", title: "E · Records: only messages sent", titleZh: "E · 记录：只看发出的消息", size: [1280, 900], ...E, ...app({ section: "record", scope: "work", records: { filter: "sent" } }) },
    {
      id: "records-stats",
      title: "E · Records: statistics",
      titleZh: "E · 记录：统计",
      size: [1280, 1000],
      ...E,
      summary: "Tokens by day and tools on the left; turns by trigger, response time and the account's limits on the right, of today's turns. Lengths without a track compare rows; no tiles, no axes. The real screen.",
      summaryZh: "左边是每天的 token 和工具调用；右边是今天按触发分的轮次、响应时间、账号额度。用无底槽的长度条比较各行，不用数字卡片和坐标轴。真实页面。",
      ...app({ section: "record", scope: "work", records: { view: 1 } }),
    },
    { id: "records-phone", title: "E · Phone: its record", titleZh: "E · 手机：记录", size: [390, 844], idiom: "phone", ...E, ...app({ section: "record", scope: "work" }) },
  ],
});
