// Draft: how values are given to plugins and MCP servers, today and two other
// ways (design/sketches/values). Same agent, same plugins, same troubles.
import { fixedDesk } from "../../../data/desk";
import { actions, backups, diagnostics, memory, messages, models, ownValuesWrong } from "../../../data/fixture";
import { Root } from "../../../screens/Root";
import { AConnection, AList } from "./sketches/values/a";
import { BList, BPage } from "./sketches/values/b";
import { definePage } from "../../seji";

const current = () => <Root desk={fixedDesk(ownValuesWrong, messages, memory, models, diagnostics, actions, backups)} nav={{ section: "plugins", scope: "work" }} />;
const currentProject = () => <Root desk={fixedDesk(ownValuesWrong, messages, memory, models, diagnostics, actions, backups)} nav={{ section: "projects", scope: "all", project: "p-bids" }} />;
const ROUND = { section: "Round 1", sectionZh: "第一轮" };

export default definePage({
  title: "Plugin values · where and how they are given",
  titleZh: "插件的值 · 在哪填、怎么填",
  description: "One agent with a plugin (field-notes: a required key not given, a key of its own on a project), an MCP server (tracker: the project's own key refused) and one with nothing to give. Today's screens, and two ways to show every value where it is used and change one at a time.",
  descriptionZh: "同一个 agent：一个插件（field-notes，要填的密钥还没填，在「供应商年审」里单独给了一个），一个 MCP 服务器（tracker，项目里单独给的 key 被拒了），一个什么都不用填的。现在的页面，和两种把每个值、每个地方都摆出来、一次只改一个的做法。",
  exploration: {
    axis: "interaction",
    scope: "page",
    goal: "Every value a plugin is given is seen with how it stands in every place it is used, changed alone, and what a change will cost is said before it is made.",
    goalZh: "给插件的每个值，都能看到它在每个用到的地方怎么样；一次只改一个；改了会怎样，改之前就说。",
    constraints: [
      "The daemon keeps names of values, never what they are; nothing new is asked of it for A, B needs nothing new either",
      "How it is used (ask, private) takes effect when picked, like 设置; only the connection is a form",
      "Controls as in design.md's Controls section (v1.9)",
    ],
    constraintsZh: [
      "daemon 只给值的名字，不给值本身；A 和 B 都不需要协议加东西",
      "怎么用（先不先问、私不私密）选了就生效，跟设置一样；只有连接是要「存下」的表单",
      "控件按 design.md 的 Controls 一节（1.9 起）",
    ],
    sparks: ["The four places values live today become one: the plugin", "State in words, never in a placeholder"],
    sparksZh: ["今天值散在四个地方，收成一个：那个插件", "值的状态用字说出来，不靠输入框里的灰字"],
    recommendation: "B: one page per plugin. The table puts a project's own values next to the usual ones, which today live on the project page, and the list stays short.",
    recommendationZh: "推荐 B：一个插件一页。表格把项目里单独给的值和平时的值放在一起（今天它们在项目页里），插件列表也短了。",
  },
  frames: [
    { id: "current", title: "Today · 插件", titleZh: "现在 · 插件页", size: [1280, 1500], role: "current", category: "usage", summary: "Values open from 修改/填上 as a form with ask and private mixed in; a kept secret is only a grey '存着，不改就留空'; a project's own values are on the project page.", summaryZh: "值要点「修改 / 填上」才看得到，表单里还混着「先不先问」和私密；存着的密钥只有输入框里一行灰字；项目里单独给的值在项目页。", render: current },
    { id: "current-project", title: "Today · a project's own values", titleZh: "现在 · 项目页里单独填值", size: [1280, 900], role: "current", category: "usage", render: currentProject },
    {
      id: "a",
      title: "A · values in the open",
      titleZh: "A · 值摆在明面上",
      size: [840, 1500],
      role: "option",
      category: "usage",
      ...ROUND,
      summary: "The list stays. Under each plugin, every value is a line saying how it stands, with a sub-line for each project that has its own; each is changed alone. Ask and private take effect when picked.",
      summaryZh: "插件列表不变。每个插件下面，每个值一行，说清它现在怎么样；项目里单独给的另起一行缩进；每行单独改。「先不先问」和私密选了就生效。",
      bet: "Nothing moves: the owner finds every value where they look today, and sees all of them without opening anything.",
      betZh: "位置不变：值还在原来找它的地方，而且不用点开就全看得到。",
      risk: "The page grows long with three plugins; the rows carry everything at once.",
      riskZh: "三个插件页面就很长了；每一行什么都摆着，挤。",
      highlights: [{ id: "h0", label: "Value lines with state words", labelZh: "每个值一行，状态用字说", kind: "component" as const }, { id: "h1", label: "Project's own as indented sub-lines", labelZh: "项目里单独给的缩进一行", kind: "component" as const }, { id: "h2", label: "换一个 / 清掉 / 用平时的 per value", labelZh: "每个值自己的「换一个 / 清掉 / 用平时的」", kind: "component" as const }, { id: "h3", label: "Ask and private apply at once", labelZh: "先不先问、私密选了就生效", kind: "component" as const }],
      render: () => <AList open="FIELD_KEY@" />,
    },
    {
      id: "a-connection",
      title: "A · changing the address says what it costs",
      titleZh: "A · 改地址之前就说要重填哪些",
      size: [840, 560],
      role: "option",
      category: "state",
      ...ROUND,
      summary: "Typing another address says at once which kept values will not come along, and the button says it too.",
      summaryZh: "一改地址，马上说哪些存着的值带不过去，按钮上也写着。",
      render: () => <AConnection />,
    },
    {
      id: "b-list",
      title: "B · one page per plugin: the list",
      titleZh: "B · 一个插件一页：列表",
      size: [840, 420],
      role: "option",
      category: "usage",
      ...ROUND,
      summary: "插件 lists one row each, that opens; what it waits for is a tag at its end.",
      summaryZh: "插件页每个一行，点开是它自己的页；等你做的事是行尾的标签。",
      bet: "A short list where what needs the owner stands out; everything else is one press away.",
      betZh: "列表短，要你处理的一眼看到；别的都在点开以后。",
      risk: "One more step to see a value; the owner has to learn that a plugin opens.",
      riskZh: "看一个值要多点一下；要知道插件是能点开的。",
      highlights: [{ id: "h0", label: "Rows that open, chevron and wash", labelZh: "能点开的行，带箭头", kind: "component" as const }, { id: "h1", label: "Tag: 要填 1 项 / 1 项不管用", labelZh: "行尾标签：要填 1 项 / 1 项不管用", kind: "component" as const }],
      render: () => <BList />,
    },
    {
      id: "b-page",
      title: "B · a plugin's page, a value being given",
      titleZh: "B · 插件页：正在填一个值",
      size: [840, 1180],
      role: "option",
      category: "usage",
      ...ROUND,
      summary: "How it stands, its values as one table (平时 and a column for each project it hangs on), how it is used, and its foot actions. A cell opens its one field under the table.",
      summaryZh: "它怎么样了、要给它的值（一张表：平时一列，挂着的每个项目一列）、怎么用；点一个格子，表下面只出它一个输入框。",
      highlights: [{ id: "h0", label: "Values × places table", labelZh: "值 × 地方的表", kind: "component" as const }, { id: "h1", label: "One field at a time, under the table", labelZh: "一次一个输入框，在表下面", kind: "component" as const }, { id: "h2", label: "Private as a Switch per project", labelZh: "每个项目一个「私密」开关", kind: "component" as const }, { id: "h3", label: "停用 / 移除 in the head", labelZh: "停用 / 移除 在页头", kind: "component" as const }],
      render: () => <BPage id="field-notes" open="FIELD_KEY@" />,
    },
    {
      id: "b-page-server",
      title: "B · a server's page: a project's own key refused",
      titleZh: "B · 服务器页：项目里单独给的 key 被拒",
      size: [840, 1100],
      role: "option",
      category: "state",
      ...ROUND,
      summary: "The refused cell is red with why, opened; the connection is its own card, changed with the warning of A.",
      summaryZh: "被拒的格子是红的，点开说为什么；连接单独一张卡，改的时候跟 A 一样先说要重填哪些。",
      render: () => <BPage id="tracker" open="X-Key@p-bids" />,
    },
  ],
});
