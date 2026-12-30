// The app on a phone: the real shell and screens (app/screens). A frame as wide
// as a phone is one to the app, so its bars are there; a browser has no tab bar
// and no navigation bar of the system's, so the app draws them (DrawnBars.tsx).
import { fixedDesk } from "../../data/desk";
import { actions, backups, diagnostics, journalWrong, memory, messages, mini, models, usual } from "../../data/fixture";
import { type Hosts, type HostState, mergedDesk } from "../../data/hosts";
import { type Nav, Root } from "../../screens/Root";
import { definePage } from "../seji";

const SIZE: [number, number] = [390, 844];
const at = (nav: Nav, s = usual) => ({ component: () => <Root desk={fixedDesk(s, messages, memory, models, diagnostics, actions, backups)} nav={nav} /> });
const open = usual.tasks.find((t) => t.status === "running") ?? usual.tasks[0]!;
const chat = usual.streams.find((x) => x.id === "chat")!;
const ended = journalWrong.turns.find((t) => t.outcome === "failed") ?? journalWrong.turns[0]!;
/** What a phone follows, through a relay. `none`: nothing yet; `down`: it does not answer. */
const follows = (state: "none" | "down" | "live") => {
  const all: HostState[] = state === "none" ? [] : [{ key: "h1", name: "书房", relay: "relay.example.com", desk: { ...fixedDesk(mini, messages, memory, models, null, [], []), url: () => "wss://relay.example.com", ...(state === "down" ? { snapshot: () => null, link: () => "down" as const, trouble: () => "away" as const } : {}) } }];
  const hosts: Hosts = { all: () => all, add: async () => ({ ok: false, why: "far" }), addByLine: async () => ({ ok: false, why: "away" }), rename: () => {}, remove: () => {} };
  return { component: () => <Root desk={mergedDesk(hosts)} hosts={hosts} /> };
};
const TABS = { section: "Tabs", sectionZh: "底部的五个标签" };
const OVER = { section: "Screens over a tab", sectionZh: "推进去的一屏" };
const FAR = { section: "Its computer", sectionZh: "连着的电脑" };

export default definePage({
  title: "On a phone",
  titleZh: "手机",
  description: "The real screens on a phone. On iOS and Android the bars are the system's (nsh TabBar and NavStack); a browser has none, so here they are drawn, without the status bar and the home indicator. The rest of the pages are on the desk page, in the frames as wide as a phone.",
  descriptionZh: "真实的页面在手机上的样子。iOS 和安卓上，上下两条栏是系统的（nsh 的 TabBar 和 NavStack）；浏览器里没有，所以这里是画出来的，也没有状态栏和 Home 指示条。其余页面在 desk 页里和手机一样宽的画框中。",
  frames: [
    { id: "now", title: "Now", titleZh: "现在", size: SIZE, ...TABS, ...at({ section: "now", scope: "all" }) },
    { id: "streams", title: "Conversations", titleZh: "对话", size: SIZE, ...TABS, ...at({ section: "streams", scope: "all" }) },
    { id: "tasks", title: "Tasks", titleZh: "任务", size: SIZE, ...TABS, ...at({ section: "tasks", scope: "all" }) },
    { id: "reminders", title: "Reminders", titleZh: "提醒", size: SIZE, ...TABS, ...at({ section: "reminders", scope: "all" }) },
    { id: "more", title: "More: the other sections", titleZh: "更多：其余分区", size: [390, 980], ...TABS, ...at({ section: "more", scope: "all" }) },
    { id: "task", title: "A task, stopped at the foot", titleZh: "一个任务，停止在屏底", size: SIZE, ...OVER, ...at({ section: "tasks", scope: "all", task: { agent: open.agent, id: open.id } }) },
    { id: "chat", title: "A conversation, whole", titleZh: "一段对话，占满整屏", size: SIZE, ...OVER, ...at({ section: "streams", scope: "all", stream: { agent: chat.agent, id: "chat" } }) },
    { id: "turn", title: "A turn in the journal", titleZh: "日志里的一轮", size: SIZE, ...OVER, ...at({ section: "journal", scope: "all", turn: { agent: ended.agent, id: ended.id } }, journalWrong) },
    { id: "first", title: "First, given a computer", titleZh: "第一次，连上电脑", size: SIZE, ...FAR, ...follows("none") },
    { id: "away", title: "The computer does not answer", titleZh: "那台电脑没应答", size: SIZE, ...FAR, ...follows("down") },
    { id: "live", title: "Following one computer", titleZh: "看着一台电脑", size: SIZE, ...FAR, ...follows("live") },
  ],
});
