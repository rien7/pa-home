// Draft: three ways to make the base controls tell themselves apart, each in
// the same scene of real modules (design/sketches/controls).
import { a } from "./sketches/controls/a";
import { b } from "./sketches/controls/b";
import { bNoBlue, type LinkLook } from "./sketches/controls/b2";
import { b3 } from "./sketches/controls/b3";
import { Gallery } from "./sketches/controls/Gallery";
import { c } from "./sketches/controls/c";
import { current } from "./sketches/controls/current";
import { Scene } from "./sketches/controls/Scene";
import { definePage, defineParams } from "../../seji";

const SIZE: [number, number] = [1180, 1060];
const ROUND = { section: "Round 1", sectionZh: "第一轮" };
const PICK = { section: "Picked", sectionZh: "选定" };
const links = defineParams({
  link: { type: "select", label: "Acting words", labelZh: "能点的字怎么认（weight 中等字重 / underline 浅下划线）", default: "weight", options: ["weight", "underline"] },
});

export default definePage({
  title: "Base controls · telling them apart",
  titleZh: "基础控件 · 让它们分得清",
  description: "One scene from the real screens (an ask, tasks under way, what you did, a plugin, its settings, a page's head) drawn with today's controls and three other sets. Only the controls change; faces, glyphs, meters, cards and type are the real ones.",
  descriptionZh: "从真实页面里挑出控件最难分清的几处，拼成一个场景：等你、进行中、你做的、插件、它的设置、页头。分别用现在的控件和三套新控件各画一遍。只换控件；脸、状态符号、进度条、卡片和字都是真实组件。",
  exploration: {
    axis: "visual",
    scope: "component",
    goal: "Make every base control say what it is at rest: does something, leads somewhere, picks a value, takes typing, or only tells — without touching the lanes, rails and modules that already work.",
    goalZh: "让每个基础控件不碰也能看出它是什么：执行、跳转、选值、输入，还是只是说明。泳道、时间轴和各个模块已经好用，不动。",
    constraints: [
      "Only components/base changes; components/status, the layouts and the words stay",
      "Each direction breaks design.md's 'radius-pill for every control' in its own way (to be recorded once picked)",
      "Contrast AA for every word that acts, light and dark",
      "A row that opens says so on a desktop too, at least on hover",
    ],
    constraintsZh: [
      "只改 components/base；components/status、布局和文字不动",
      "三个方向都会以各自的方式打破 design.md 的「每个控件都用 radius-pill」（选定后再记进去）",
      "能点的字在浅色和深色下都要达到 AA 对比度",
      "能打开的行在桌面端也要说出来，至少鼠标停上去时",
    ],
    sparks: ["The plan's own ○ ● ✓ as radio and check marks", "macOS: links in the accent colour, push buttons filled", "Hardware: keys with a lip, selectors with a lamp"],
    sparksZh: ["计划步骤里现成的 ○ ● ✓，拿来当单选和多选的标记", "macOS：链接用强调色，按钮是实心的", "硬件面板：带边沿的按键，带指示灯的选择器"],
    recommendation: "Picked: B without its blue, as nsh's guide has it (b-ui). Earlier: A (刻度): it borrows the modules' own marks, so the controls finally speak the same language as the lanes and rails, and it adds no colour to an all-ink page. Take from C the → that a row which opens shows at rest if hover alone feels too hidden.",
    recommendationZh: "已选：B 去掉蓝色，并照 nsh 指南改过（b-ui）。之前的推荐是 A「刻度」：直接借用模块里现成的标记，控件终于和泳道、时间轴说同一种话，而且不给全黑白的页面添颜色。如果觉得只在鼠标停上去时才出现 › 太隐蔽，可以从 C 借「能打开的行平时就有 →」。",
  },
  frames: [
    {
      id: "b-ui",
      title: "B′ · as nsh's guide has it",
      titleZh: "B′ · 照 nsh 指南改过",
      role: "candidate",
      ...PICK,
      size: SIZE,
      summary: "Commands are ghost buttons in a toolbar, never link-styled words; a place to go is a ghost button with a drawn chevron; a setting that takes effect at once is a switch; views are tabs; every control wraps its nsh/base element; marks are drawn.",
      summaryZh: "命令改成 ghost 按钮，同一件事的几个放进一条 Toolbar，不再是链接样式的字；去别处是 ghost 按钮加画出来的 ›；选了马上生效的设置用开关；切换视图用标签页；每个控件都包着 nsh/base 里对应的组件；›、✓ 都是画出来的。",
      bet: "nsh's own guide and the common libraries agree: a command is a button however quiet, a value has a mark, a link is an address.",
      betZh: "nsh 自己的指南和常见组件库都这么做：命令再安静也是按钮，选值要有标记，链接只给地址。",
      risk: "Ghost buttons look like ink words at rest; they are told by their place (a toolbar at a row's end), their hover and their focus ring, not at rest alone.",
      riskZh: "ghost 按钮平时看起来还是黑色的字，要靠位置（行尾的一条）、鼠标停上去的底色和键盘焦点框来认，不是平时一眼就能看出来。",
      impact: {
        summary: "A `ui` layer in components/base on nsh/base: Button (5 variants, 3 sizes), Actions (Toolbar), Link (addresses only), Choices (RadioGroup), Toggles, Switch, Checkbox, Tabs, Field (Input), Tag, Row, Meta and Label text; Icon gains chevron, check and plus; Views and Action go. No new token.",
        summaryZh: "在 components/base 里建一层包着 nsh/base 的 ui 组件：Button（5 种样式、3 种尺寸）、Actions（Toolbar）、Link（只给地址）、Choices（RadioGroup）、Toggles、Switch、Checkbox、Tabs、Field（Input）、Tag、Row，以及 Meta、Label 两种文字；Icon 加 chevron、check、plus；去掉 Views 和 Action。不加 token。",
        scope: "component",
        tokens: 0,
        components: ["Button", "Action", "Choices", "Toggles", "Views", "TextField", "Tag", "Row", "ListRow", "CardHead", "ActRow", "Icon", "Chevron"],
      },
      component: () => <Scene k={b3} />,
    },
    {
      id: "b-ui-gallery",
      title: "B′ · every control, every state",
      titleZh: "B′ · 所有控件和状态",
      role: "candidate",
      ...PICK,
      size: [1180, 1500],
      summary: "The one page nsh's guide asks for: every control of the ui layer at rest, hovered, pressed, focused and disabled. Switch light and dark in the frame's toolbar.",
      summaryZh: "nsh 指南要求的那一页：ui 层每个控件的平时、鼠标停着、按下、键盘焦点、不可用。浅色深色在画框工具栏里切换。",
      component: () => <Gallery />,
    },
    {
      id: "b-plain",
      title: "B′ · Ink, in the colours there are",
      titleZh: "B′ · 墨水，用原来的颜色",
      role: "candidate",
      ...PICK,
      size: SIZE,
      summary: "B without its blue: buttons filled (black, or the accent grey), fields and the picked value outlined, views as tabs, actions at a line's end. Acting words ink, told by weight or a pale underline (参数).",
      summaryZh: "B 去掉蓝色：按钮实心（黑，或 accent 浅灰），只有输入框和选中的值有描边，切换视图用下划线标签，操作排到行尾。能点的字用正文黑，靠中等字重或浅下划线来认（在参数里切换）。",
      bet: "Fill means 'do', outline means 'type' or 'picked': the shape tells it, so no colour has to.",
      betZh: "实心表示执行，描边表示输入或已选：靠形状来区分，就不需要颜色。",
      risk: "Ink words that act sit next to ink titles; they lean on weight and on keeping to a line's end.",
      riskZh: "能点的字和标题一样是黑色，只能靠字重和固定在行尾来认。",
      impact: {
        summary: "Button, Action, Choices, Toggles, Views (views only), TextField, Tag, Row, CardHead's link; no new token; design.md: controls are no longer all pills alike, acting words may be medium.",
        summaryZh: "改 Button、Action、Choices、Toggles、Views（只留给视图）、TextField、Tag、Row、CardHead 的链接；不加 token；design.md 要改两条：控件不再都是同样的胶囊，能点的字可以用中等字重。",
        scope: "component",
        tokens: 0,
        components: ["Button", "Action", "Choices", "Toggles", "Views", "TextField", "Tag", "Row", "ListRow", "CardHead", "ActRow"],
      },
      ...links.frame((p) => <Scene k={bNoBlue(p.link as LinkLook)} />),
    },
    {
      id: "current",
      title: "Today",
      titleZh: "现在",
      role: "current",
      size: SIZE,
      summary: "Every control a pill or grey words: buttons, picks and fields look alike; actions read as captions.",
      summaryZh: "所有控件不是胶囊就是灰字：按钮、选项、输入框长得一样，操作读起来像说明。",
      component: () => <Scene k={current} />,
    },
    {
      id: "a",
      title: "A · Marks",
      titleZh: "A · 刻度",
      role: "option",
      ...ROUND,
      size: SIZE,
      summary: "Only buttons stay pills. A value is picked by ○ ● (one) or a box (any); acting words are ink and medium, leading ones end in ›; fields are sunk grey panels; tags are a dot and words.",
      summaryZh: "只有按钮还是胶囊。选一个用 ○ ●，选几个用方框；能点的字是黑色中等字重，跳转后面带 ›；输入框是下沉的灰色面板；标签只是小圆点加字。",
      bet: "The plan's ○ ● ✓ already mean 'state' everywhere; reusing them for picks makes a value read as a value, with no new colour.",
      betZh: "计划步骤里的 ○ ● ✓ 本来就表示状态；拿来表示选项，选值自然就读成选值，也不用加颜色。",
      risk: "Ink links next to ink titles: a link is told by its weight and place (a row's end), not by colour, so a link inside a sentence is weaker.",
      riskZh: "黑色链接挨着黑色标题，只能靠字重和位置（行尾）区分，不靠颜色；夹在句子里的链接会弱一些。",
      highlights: [
        { id: "a-ring", label: "○ ● radio marks from the plan", labelZh: "单选用计划步骤的 ○ ●", kind: "component" },
        { id: "a-ink", label: "Acting words in ink, medium", labelZh: "能点的字：黑色、中等字重", kind: "component", pillar: "typography" },
        { id: "a-go", label: "› after a link that leads", labelZh: "跳转的链接后面带 ›", kind: "component" },
        { id: "a-well", label: "Fields as sunk grey panels", labelZh: "输入框是下沉的灰色面板", kind: "component", pillar: "shape-motion" },
        { id: "a-tag", label: "Tags as dot + words", labelZh: "标签只是小圆点加字", kind: "component" },
      ],
      component: () => <Scene k={a} />,
    },
    {
      id: "b",
      title: "B · Ink",
      titleZh: "B · 墨水",
      role: "option",
      ...ROUND,
      size: SIZE,
      summary: "One blue for 'can be pressed': links, the picked value, a hovered row. Buttons are filled (black or a grey wash), so outlines mean typing; views of a list are tabs.",
      summaryZh: "加一种蓝色，只表示「能点」：链接、选中的值、鼠标停着的行。按钮都是实心的（黑或浅灰），所以描边只表示输入；切换视图用下划线标签。",
      bet: "Colour is the fastest cue: anything blue can be pressed, and the state can share a line with its actions.",
      betZh: "颜色是最快的提示：蓝色的就能点，状态和操作挤在同一行也分得清。",
      risk: "A blue that is not the agents' blue tone has to be found; it adds a hue to a page whose only colours were states and agents.",
      riskZh: "这种蓝要和 agent 的蓝色身份分开，不好找；页面原来只有状态色和 agent 色，现在多了一种。",
      highlights: [
        { id: "b-blue", label: "One blue for anything pressable", labelZh: "能点的东西统一用一种蓝", kind: "token", pillar: "color" },
        { id: "b-wash", label: "Filled grey secondary buttons", labelZh: "次要按钮是实心浅灰", kind: "component" },
        { id: "b-pick", label: "Picked value outlined in blue", labelZh: "选中的值是蓝色描边", kind: "component" },
        { id: "b-tabs", label: "Underline tabs for views", labelZh: "切换视图用下划线标签", kind: "component" },
      ],
      component: () => <Scene k={b} />,
    },
    {
      id: "c",
      title: "C · Keys",
      titleZh: "C · 仪表键",
      role: "option",
      ...ROUND,
      size: SIZE,
      summary: "Controls as an instrument's keys: square corners with a lip; a row's actions one strip of keys at its end; a setting a selector with a lamp; tags stamped in mono; rows that open show → at rest.",
      summaryZh: "控件像仪器上的按键：方角，底边厚一点；一行的操作合成一条按键条放在行尾；设置是带指示灯的选择器；标签像盖的章，等宽字；能打开的行平时就有 →。",
      bet: "Keys beside readings is the oldest way to tell 'what I press' from 'what it shows'; it suits the lanes' instrument look.",
      betZh: "按键和读数分开，是区分「我按什么」和「它显示什么」最老的办法，也和泳道的仪器感搭。",
      risk: "The loudest: many strips in a long list add weight, and the page leans from calm toward a control panel.",
      riskZh: "最显眼的一套：长列表里很多按键条会变重，页面会从安静偏向控制台。",
      highlights: [
        { id: "c-key", label: "Square keys with a lip", labelZh: "带边沿的方角按键", kind: "component", pillar: "shape-motion" },
        { id: "c-strip", label: "Row actions as one key strip", labelZh: "行内操作合成一条按键条", kind: "component" },
        { id: "c-lamp", label: "Selector with a lamp", labelZh: "带指示灯的选择器", kind: "component" },
        { id: "c-arrow", label: "→ on rows that open, at rest", labelZh: "能打开的行平时就有 →", kind: "component" },
      ],
      component: () => <Scene k={c} />,
    },
  ],
});
