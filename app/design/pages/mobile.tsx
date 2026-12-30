// Draft: lists where there are tables, and the app on a phone the way a phone is held.
import { View, token } from "nsh";

import { fixedDesk } from "../../data/desk";
import { actions, backups, diagnostics, memory, messages, models, usual } from "../../data/fixture";
import { ChatPage } from "../../screens/Chat";
import { Home } from "../../screens/Home";
import { Root } from "../../screens/Root";
import { TasksPage } from "../../screens/Tasks";
import { QuotaList, TasksAsList } from "../sketches/mobile/lists";
import { IPHONE, Phone, PhoneMore, PhoneTask, PhoneTasks } from "../sketches/mobile/phone";
import { definePage, defineParams } from "../seji";

const rowEnd = defineParams({
  end: {
    type: "select",
    label: "Row ends with",
    labelZh: "行尾",
    default: "stop",
    options: [
      { value: "stop", label: "Stop", labelZh: "停止" },
      { value: "open", label: "The way in", labelZh: "进去的箭头" },
    ],
  },
});

const desk = () => fixedDesk(usual, messages, memory, models, diagnostics, actions, backups);
const open = usual.tasks.find((t) => t.status === "running") ?? usual.tasks[0]!;
const badges = { now: 3, streams: 1, tasks: 3, reminders: 0 };

export default definePage({
  title: "Lists, and the phone",
  titleZh: "列表，和手机上的样子",
  description: "A table while it has the room, a list when it does not, by the width the list itself has; on a phone, sections under the thumb and details as screens of their own. Current next to each option.",
  descriptionZh: "宽度够时是表格，不够时变成列表，看的是列表自己有多宽；手机上把常用的分区放到拇指够得着的底部，点开的东西各占一屏。每组都把现在的样子放在旁边。",
  exploration: {
    axis: "interaction",
    scope: "system",
    goal: "Tables while there is room and lists when there is not, and a phone layout that follows how a phone is held: tabs at the bottom, big titles, rows a finger finds, a detail as its own screen.",
    goalZh: "宽度够时是表格、不够时是列表；手机按手机的拿法来：底部标签、大标题、手指好按的整行、点开的东西单独一屏。",
    constraints: [
      "design.md stays: one face per agent, one glyph set, a time said small at the end of the first line, never a column of its own",
      "No new colours or type sizes; the same components",
      "On iOS the tab bar is the system's (nsh/mobile TabBar, Liquid Glass on iOS 26) and screens are a NavStack with swipe back; drawn here as stand-ins, with an iPhone's safe area (status bar and Dynamic Island above, home indicator below)",
    ],
    constraintsZh: [
      "design.md 不变：一个 agent 一张脸，一套状态符号，时间小字写在第一行末尾，不单独占一列",
      "不加新颜色和字号，用现有组件",
      "iOS 上底部标签栏用系统的（nsh/mobile 的 TabBar，iOS 26 上是液态玻璃），页面是能侧滑返回的 NavStack；画布上没有系统控件，这里画的是替身，并按 iPhone 的安全区留出上面的状态栏和灵动岛、下面的 Home 指示条",
    ],
    recommendation: "A table from 720pt of its own width, list rows (A) below it, decided by the list's own width; on the phone the native shape (C).",
    recommendationZh: "列表自己有 720pt 以上用表格，以下用 A 的列表行，按列表自己的宽度判断；手机选 C。",
  },
  frames: [
    // A table while it has the room, a list when it does not.
    { id: "tasks-now", title: "Tasks · wide, a table (stays)", titleZh: "任务 · 宽：表格（不变）", size: [1280, 900], role: "current", section: "Table when wide, list when not", sectionZh: "宽是表格，窄是列表", summaryZh: "列表自己有 720pt 以上时，还是现在这张表：每列对齐，一眼比较几个任务的进度和时间。", component: () => <Root desk={desk()} nav={{ section: "tasks", scope: "all" }} /> },
    { id: "tasks-narrow-now", title: "Tasks · narrow, now", titleZh: "任务 · 窄：现在", size: [390, 844], role: "current", section: "Table when wide, list when not", sectionZh: "宽是表格，窄是列表", summaryZh: "现在窄了只把步数和时间挪到第二行，头像和「停止」还是右边两列，标题被挤成两行。", component: () => <Root desk={desk()} nav={{ section: "tasks", scope: "all" }} /> },
    {
      id: "tasks-narrow",
      title: "A · Tasks, narrow: a list",
      titleZh: "A · 任务，窄：列表",
      size: [390, 844],
      role: "option",
      section: "Table when wide, list when not",
      sectionZh: "宽是表格，窄是列表",
      summaryZh: "不够宽时一行一件事：名字和时间一行，在做什么一行，谁、在哪、第几步连成一句。行尾只留一样：「停止」，或者（参数里换）进去的箭头，停止放到点开后的那一屏。",
      betZh: "窄的时候不再硬撑几列，标题能一行放下。",
      riskZh: "比表格每行高一些。",
      highlights: [
        { id: "time", label: "Time at the end of the first line", labelZh: "时间在第一行末尾", kind: "layout" },
        { id: "facts", label: "Facts as one sentence, not columns", labelZh: "信息连成一句，不分列", kind: "layout" },
        { id: "one-end", label: "One thing at the row's end", labelZh: "行尾只放一样东西", kind: "layout" },
      ],
      ...rowEnd.frame((p) => <TasksAsList s={usual} end={p.end} />),
    },
    {
      id: "tasks-pane",
      title: "A · Tasks beside a pane: a list too",
      titleZh: "A · 任务旁边开着详情：也是列表",
      size: [640, 844],
      role: "option",
      section: "Table when wide, list when not",
      sectionZh: "宽是表格，窄是列表",
      summaryZh: "看的是列表自己有多宽，不是窗口：窗口很宽，但旁边开着详情、只剩 640pt 时，也换成列表。",
      ...rowEnd.frame((p) => <TasksAsList s={usual} end={p.end} />),
    },
    { id: "usage-narrow-now", title: "Usage limits · narrow, now", titleZh: "额度 · 窄：现在", size: [390, 520], role: "current", section: "Table when wide, list when not", sectionZh: "宽是表格，窄是列表", component: () => <Root desk={desk()} nav={{ section: "usage", scope: "all" }} /> },
    {
      id: "usage-list",
      title: "A · Usage limits, narrow: a list",
      titleZh: "A · 额度，窄：列表",
      size: [390, 420],
      role: "option",
      section: "Table when wide, list when not",
      sectionZh: "宽是表格，窄是列表",
      summaryZh: "宽时还是「名字 | 条 | 百分比 | 时间」四列；窄时名字、百分比、什么时候重新开始一行，条在下面拉满。",
      component: () => (
        <View class="flex-1" style={{ backgroundColor: token("background"), padding: 16 }}>
          <QuotaList rows={[{ name: "每 5 小时", used: 0.34, reset: "今天 16:00 重新开始" }, { name: "每周", used: 0.41, reset: "周五 09:00 重新开始" }, { name: "每周（Big）", used: 0.12, reset: "周五 09:00 重新开始" }]} />
        </View>
      ),
    },
    { id: "reminders-narrow-now", title: "Reminders · narrow (already a list)", titleZh: "提醒 · 窄（已经是列表）", size: [390, 844], role: "current", section: "Table when wide, list when not", sectionZh: "宽是表格，窄是列表", summaryZh: "提醒的一周本来就这样：1200pt 以上七列，以下按天列出来。改的是判断依据：也看它自己有多宽。", component: () => <Root desk={desk()} nav={{ section: "reminders", scope: "all" }} /> },

    // The phone.
    { id: "phone-now", title: "Phone · now", titleZh: "手机 · 现在", size: [390, 844], role: "current", section: "The phone", sectionZh: "手机", component: () => <Root desk={desk()} nav={{ section: "now", scope: "all" }} /> },
    { id: "phone-tasks-now", title: "Phone · tasks now", titleZh: "手机 · 任务现在", size: [390, 844], role: "current", section: "The phone", sectionZh: "手机", component: () => <Root desk={desk()} nav={{ section: "tasks", scope: "all" }} /> },
    {
      id: "phone-b",
      title: "B · Tabs at the bottom, pages as they are",
      titleZh: "B · 底部标签，页面不动",
      size: [390, 844],
      role: "option",
      section: "The phone",
      sectionZh: "手机",
      summaryZh: "只换导航：顶上那条横着滑的 14 个分区，换成底部 5 个标签（现在、对话、任务、提醒、更多），其余分区放进「更多」。看谁（全部 / 某个 agent）是右上角一个按钮。页面本身不变。",
      betZh: "改动最小，最常用的四个分区一下就点到。",
      riskZh: "页面还是卡片套卡片、小字链接当按钮，手指按起来照样费劲。",
      highlights: [
        { id: "tabs", label: "Five tabs at the bottom", labelZh: "底部五个标签", kind: "layout" },
        { id: "scope", label: "Who is shown: one button at the top", labelZh: "看谁：右上角一个按钮", kind: "component" },
      ],
      component: () => (
        <Phone title="" tab="now" badges={badges}>
          <Home desk={desk()} scope="all" />
        </Phone>
      ),
    },
    {
      id: "phone-b-tasks",
      title: "B · Tasks",
      titleZh: "B · 任务",
      size: [390, 844],
      role: "option",
      section: "The phone",
      sectionZh: "手机",
      component: () => (
        <Phone title="" tab="tasks" badges={badges}>
          <TasksPage desk={desk()} scope="all" onOpen={() => {}} />
        </Phone>
      ),
    },
    {
      id: "phone-c-tasks",
      title: "C · Native: big title, grouped rows",
      titleZh: "C · 原生的样子：大标题、分组整行",
      size: [390, 844],
      role: "option",
      section: "The phone",
      sectionZh: "手机",
      summaryZh: "B 的导航，再把页面改成手机的样子：大标题；列表是分组的整行，至少 52pt 高，整行点进去；行里不放「停止」这类小字链接，操作都在点开后的那一屏。卡片不再套卡片。",
      betZh: "像系统自带的 app 一样用：拇指点整行、点开、左上角或侧滑回来。",
      riskZh: "每一页都要有手机版的写法，工作量最大；桌面和手机的页面会分开长。",
      highlights: [
        { id: "title", label: "Big title", labelZh: "大标题", kind: "layout" },
        { id: "rows", label: "Grouped rows, a finger high", labelZh: "分组整行，手指高", kind: "component" },
        { id: "push", label: "Actions on the item's own screen", labelZh: "操作在点开后的那一屏", kind: "layout" },
      ],
      component: () => (
        <Phone title="任务" tab="tasks" badges={badges}>
          <PhoneTasks s={usual} />
        </Phone>
      ),
    },
    {
      id: "phone-c-task",
      title: "C · A task, opened",
      titleZh: "C · 点开一个任务",
      size: [390, 844],
      role: "option",
      section: "The phone",
      sectionZh: "手机",
      summaryZh: "点开后单独一屏：左上角回「任务」（iOS 上也能从左边缘侧滑回去），底部标签让开，唯一的操作是底部一个整宽的按钮。",
      component: () => (
        <Phone title={open.title} back="任务">
          <PhoneTask s={usual} t={open} />
        </Phone>
      ),
    },
    {
      id: "phone-c-more",
      title: "C · More",
      titleZh: "C · 更多",
      size: [390, 844],
      role: "option",
      section: "The phone",
      sectionZh: "手机",
      summaryZh: "其余分区按侧栏的分组列出来，带数字，整行点进去。",
      component: () => (
        <Phone title="更多" tab="more" badges={badges}>
          <PhoneMore />
        </Phone>
      ),
    },
    {
      id: "phone-c-chat",
      title: "C · A conversation",
      titleZh: "C · 一段对话",
      size: [390, 844],
      role: "option",
      section: "The phone",
      sectionZh: "手机",
      summaryZh: "对话占满整屏：顶栏、分区标签和底部标签都让开，只留回去的路和输入框。",
      component: () => (
        <Phone title="" bare>
          <View class="flex-1" style={{ paddingTop: IPHONE.top, paddingBottom: IPHONE.bottom }}>
            <ChatPage desk={desk()} scope="work" open={{ agent: "work", id: "chat" }} />
          </View>
        </Phone>
      ),
    },
  ],
});
