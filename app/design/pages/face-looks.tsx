import { Text, token, View } from "nsh";

import { LOOK, type Look, TONES, type Tone } from "../../../protocol/src/index.ts";
import { Face } from "../../components/agent/Face";
import type { Mood } from "../../components/theme";
import { toneWord } from "../../data/actions";
import { lookWord } from "../../data/words";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const moods = ["idle", "working", "offline", "parked"] as const;
const sizes = [14, 16, 20, 32] as const;
const tops = [...LOOK.top];
const sides = [...LOOK.side];
const shapes = [...LOOK.shape];
const skins = [...LOOK.skin];
const eyeses = [...LOOK.eyes];
const moves = [...LOOK.move];
const sketchTones = [...TONES];
type Move = (typeof LOOK.move)[number];
const word: Record<string, string> = { ...toneWord, ...lookWord.top, ...lookWord.side, ...lookWord.shape, ...lookWord.skin };
const eyeWord: Record<string, string> = lookWord.eyes;
const moveWord: Record<string, string> = lookWord.move;
type Face1 = Look & { tone: Tone };
/** A face with its room around it, as the parts reach out of it. */
function Avatar(props: Face1 & { mood?: Mood; size?: number; at?: number }) {
  const s = () => props.size ?? 32;
  const look = (): Look => ({ shape: props.shape, top: props.top, side: props.side, skin: props.skin, eyes: props.eyes, move: props.move });
  return (
    <View style={{ width: s() * 1.6, height: s() * 1.52, paddingLeft: s() * 0.3, paddingTop: s() * 0.32 }}>
      <Face tone={props.tone} look={look()} mood={props.mood ?? "idle"} size={s()} at={props.at} />
    </View>
  );
}

const Label = (props: { text: string }) => (
  <Text style={{ width: 84, fontFamily: token("font-sans"), fontSize: token("text-caption"), lineHeight: 16, color: token("foreground-secondary") }}>{props.text}</Text>
);

/** One row per option: its name, then its cases. */
function Rows<T extends string>(props: { of: T[]; label?: (t: T) => string; cell: (t: T) => any }) {
  return (
    <Stage card gap={4}>
      <Each of={props.of}>
        {(t) => (
          <View class="flex-row items-center" style={{ gap: 4 }}>
            <Label text={(props.label ?? ((x: T) => word[x] ?? x))(t())} />
            {props.cell(t())}
          </View>
        )}
      </Each>
    </Stage>
  );
}

const BySize = (look: Face1) => (
  <View class="flex-row items-end" style={{ gap: 4 }}>
    <Each of={[...sizes]}>{(s) => <Avatar {...look} size={s()} />}</Each>
  </View>
);
const ByMood = (look: Face1) => (
  <View class="flex-row items-end" style={{ gap: 2 }}>
    <Each of={[...moods]}>{(m) => <Avatar {...look} mood={m()} size={28} />}</Each>
  </View>
);

/** A spread of combinations, picked by a fixed walk so the frame stays the same. */
const spread: Face1[] = Array.from({ length: 30 }, (_, i) => ({
  tone: sketchTones[i % 5]!,
  top: tops[(i * 3 + 1) % tops.length]!,
  side: i % 3 === 0 ? sides[(i * 5 + 2) % sides.length]! : "none",
  shape: i % 4 === 1 ? shapes[(i * 2 + 1) % shapes.length]! : "square",
  skin: i % 2 === 0 ? skins[(i * 7 + 3) % skins.length]! : "none",
  eyes: eyeses[(i * 5) % eyeses.length]!,
}));

const names = ["工作 PA", "生活 PA", "家务 PA", "读书 PA", "健身 PA", "理财 PA", "旅行 PA", "孩子 PA"];
const strip: Face1[] = [
  { tone: "blue", top: "antenna" },
  { tone: "green", top: "sprout" },
  { tone: "violet", top: "ears" },
  { tone: "teal", side: "phones" },
  { tone: "rose", top: "horn", skin: "cheeks" },
  { tone: "blue", top: "bulb", shape: "tall" },
  { tone: "green", shape: "ghost", eyes: "dot" },
  { tone: "violet", side: "bow", skin: "cap" },
];
const stripMoods = ["working", "idle", "parked", "offline", "idle", "idle", "offline", "idle"] as const;

const moveLook: Record<Move, Face1> = {
  none: { tone: "blue" },
  blink: { tone: "blue" },
  hop: { tone: "green", side: "feet" },
  tilt: { tone: "violet", top: "ears" },
  wiggle: { tone: "teal", top: "sprout" },
  look: { tone: "rose" },
  own: { tone: "blue", top: "antenna" },
};

const params = defineParams({
  tone: { type: "select", label: "颜色", default: "blue", options: ["blue", "green", "violet", "teal", "rose"] },
  shape: { type: "select", label: "外形", default: "square", options: ["square", "squarer", "tall", "wide", "ghost", "bell", "tilt"] },
  top: { type: "select", label: "顶上", default: "antenna", options: ["none", "antenna", "ears", "sprout", "tuft", "horn", "bulb", "twin"] },
  side: { type: "select", label: "两侧和底下", default: "none", options: ["none", "phones", "bolts", "feelers", "bow", "scarf", "feet", "wings"] },
  skin: { type: "select", label: "底纹", default: "none", options: ["none", "cap", "chin", "split", "cheeks", "freckles", "stripe", "corner"] },
  eyes: { type: "select", label: "眼睛", default: "bar", options: ["bar", "dot", "wide", "apart", "close", "high", "low"] },
  move: { type: "select", label: "悬停动作", default: "own", options: ["none", "blink", "hop", "tilt", "wiggle", "look", "own"] },
  mood: { type: "select", label: "状态", default: "idle", options: ["idle", "working", "offline", "parked"] },
  size: { type: "number", label: "大小", default: 64, min: 12, max: 96 },
});

const A = { section: "Parts", sectionZh: "部件" };
const B = { section: "Under the pointer", sectionZh: "悬停动作" };
const C = { section: "Together", sectionZh: "组合起来" };

export default definePage({
  title: "Face · more looks",
  titleZh: "头像 · 更多组合",
  description:
    "Who an agent is, drawn as more parts than its tone. Taken from generated-avatar projects: DiceBear's bottts (top, sides, texture as separate parts), boring-avatars' beam (eye spread, tilt) and bauhaus (split fills), facehash (eye shapes, a move under the pointer), Multiavatar (parts multiplied). Every part is kept through every mood; the mood keeps the eyes and the grey of offline. Parts are drawn in the features' ink: in the fill they were lost under 20pt.",
  descriptionZh:
    "用颜色以外的更多部件认出是哪个 agent。参考生成头像的开源项目：DiceBear 的 bottts（顶上、两侧、纹理各是一个部件）、boring-avatars 的 beam（眼距、歪头）和 bauhaus（分块底色）、facehash（眼睛形状、悬停时动一下）、Multiavatar（部件相乘）。每个部件在所有状态下都在；状态仍然只改眼睛，离线仍然变灰。部件用五官的深色画。",
  exploration: { goal: "Which parts read at 14–20pt, beside every mood, and which to keep.", goalZh: "哪些部件在 14–20pt 认得出、和每种状态放一起不乱，留哪些。" },
  frames: [
    { id: "tops", title: "Top · sizes", titleZh: "顶上 · 各尺寸", summaryZh: "14 / 16 / 20 / 32pt。", size: [360, 460], ...A, render: () => <Rows of={tops} cell={(t) => BySize({ tone: "blue", top: t })} /> },
    { id: "tops-moods", title: "Top · moods", titleZh: "顶上 · 各状态", summaryZh: "空闲、在用工具、离线、暂停（在想和空闲一样，不画三个点）。", size: [360, 460], ...A, render: () => <Rows of={tops} cell={(t) => ByMood({ tone: "violet", top: t })} /> },
    { id: "sides", title: "Sides and under · sizes", titleZh: "两侧和底下 · 各尺寸", size: [360, 460], ...A, render: () => <Rows of={sides} cell={(t) => BySize({ tone: "green", side: t })} /> },
    { id: "sides-moods", title: "Sides and under · moods", titleZh: "两侧和底下 · 各状态", size: [360, 460], ...A, render: () => <Rows of={sides} cell={(t) => ByMood({ tone: "teal", side: t })} /> },
    { id: "shapes", title: "Outline · sizes", titleZh: "外形 · 各尺寸", summaryZh: "不用圆形：圆形是真人。", size: [360, 420], ...A, render: () => <Rows of={shapes} cell={(t) => BySize({ tone: "rose", shape: t })} /> },
    { id: "shapes-moods", title: "Outline · moods", titleZh: "外形 · 各状态", size: [360, 420], ...A, render: () => <Rows of={shapes} cell={(t) => ByMood({ tone: "blue", shape: t })} /> },
    { id: "skins", title: "On the fill · sizes", titleZh: "底纹 · 各尺寸", summaryZh: "用五官深色的 16%（腮红 28%、雀斑 45%）。", size: [360, 460], ...A, render: () => <Rows of={skins} cell={(t) => BySize({ tone: "violet", skin: t })} /> },
    { id: "skins-tones", title: "On the fill · tones", titleZh: "底纹 · 各颜色", size: [360, 460], ...A, render: () => <Rows of={skins} cell={(t) => <View class="flex-row items-end" style={{ gap: 2 }}><Each of={sketchTones}>{(c) => <Avatar tone={c()} skin={t} size={28} />}</Each></View>} /> },
    { id: "eyes", title: "Eyes · moods", titleZh: "眼睛 · 各状态", summaryZh: "眼睛的样子和位置跟着身份，状态照旧在上面变：看旁边、闭上、半闭。", size: [360, 420], ...A, render: () => <Rows of={eyeses} label={(e) => eyeWord[e]} cell={(e) => ByMood({ tone: "green", eyes: e })} /> },
    { id: "eyes-sizes", title: "Eyes · sizes", titleZh: "眼睛 · 各尺寸", size: [360, 420], ...A, render: () => <Rows of={eyeses} label={(e) => eyeWord[e]} cell={(e) => BySize({ tone: "green", eyes: e })} /> },
    { id: "tones", title: "Tones · moods", titleZh: "颜色 · 各状态", summaryZh: "加了青和玫红（浅色和深色的对比度都在 6.6 以上）；不用琥珀、红、灰：分别是等你、失败、离线。", size: [360, 260], ...A, render: () => <Rows of={sketchTones} cell={(c) => ByMood({ tone: c, top: "antenna" })} /> },
    {
      id: "moves",
      title: "Moves, frame by frame",
      titleZh: "悬停动作 · 逐帧",
      summaryZh: "指针移上去时播一次，和图标一样；要求减少动态时不动。每行 0–750ms。",
      size: [420, 420],
      ...B,
      render: () => <Rows of={moves} label={(m) => moveWord[m]} cell={(m) => <View class="flex-row items-end" style={{ gap: 2 }}><Each of={[0, 150, 300, 450, 600, 750]}>{(t) => <Avatar {...moveLook[m]} move={m} size={28} at={t()} />}</Each></View>} />,
    },
    {
      id: "moves-live",
      title: "Moves, under the pointer",
      titleZh: "悬停动作 · 移上去试",
      size: [420, 200],
      ...B,
      render: () => (
        <Stage card row gap={12}>
          <Each of={moves.filter((m) => m !== "none")}>
            {(m) => (
              <View class="items-center" style={{ gap: 2 }}>
                <Avatar {...moveLook[m()]} move={m()} size={36} />
                <Text style={{ fontFamily: token("font-sans"), fontSize: token("text-caption"), lineHeight: 16, color: token("foreground-secondary") }}>{moveWord[m()]}</Text>
              </View>
            )}
          </Each>
        </Stage>
      ),
    },
    {
      id: "spread",
      title: "Thirty together",
      titleZh: "三十个放一起",
      summaryZh: "5 色 × 8 顶上 × 8 两侧 × 7 外形 × 8 底纹 × 7 眼睛，约 12.5 万种；这里随手挑 30 个，每个只用两三样。",
      size: [440, 330],
      ...C,
      render: () => (
        <Stage card row gap={4}>
          <Each of={spread}>{(l) => <Avatar {...l()} size={32} />}</Each>
        </Stage>
      ),
    },
    {
      id: "strip",
      title: "In the agents' strip",
      titleZh: "放进顶上的 agent 栏",
      summaryZh: "20pt，各种状态；离线的两个靠部件还认得出。",
      size: [980, 120],
      ...C,
      render: () => (
        <Stage gap={0}>
          <View class="flex-row items-center" style={{ gap: 10, height: 48, paddingHorizontal: 12, borderRadius: token("radius"), backgroundColor: token("sidebar") }}>
            <Each of={strip}>
              {(l, i) => (
                <View class="flex-row items-center" style={{ gap: 2 }}>
                  <Avatar {...l()} mood={stripMoods[i()]} size={20} />
                  <Text style={{ fontFamily: token("font-sans"), fontSize: token("text-body"), lineHeight: 18, color: token("foreground") }}>{names[i()]}</Text>
                </View>
              )}
            </Each>
          </View>
        </Stage>
      ),
    },
    { id: "try", title: "Try one", titleZh: "单个试", summaryZh: "移上去看悬停动作。", size: [260, 220], ...C, ...params.frame((p) => <Stage row><Avatar tone={p.tone as any} shape={p.shape as any} top={p.top as any} side={p.side as any} skin={p.skin as any} eyes={p.eyes as any} move={p.move as any} mood={p.mood as any} size={p.size} /></Stage>) },
  ],
});
