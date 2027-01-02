import { Face } from "../../components/agent/Face";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  tone: { type: "select", default: "blue", options: ["green", "blue", "violet", "teal", "rose"] },
  mood: { type: "select", default: "idle", options: ["idle", "thinking", "working", "offline", "parked"] },
  size: { type: "number", default: 32, min: 12, max: 64 },
  badge: { type: "boolean", default: false },
  worker: { type: "number", default: 0, min: 0, max: 9 },
  shape: { type: "select", default: "square", options: ["square", "squarer", "tall", "wide", "ghost", "bell", "tilt"] },
  top: { type: "select", default: "none", options: ["none", "antenna", "ears", "sprout", "tuft", "horn", "bulb", "twin"] },
  side: { type: "select", default: "none", options: ["none", "phones", "bolts", "feelers", "bow", "scarf", "feet", "wings"] },
  skin: { type: "select", default: "none", options: ["none", "cap", "chin", "split", "cheeks", "freckles", "stripe", "corner"] },
  eyes: { type: "select", default: "bar", options: ["bar", "dot", "wide", "apart", "close", "high", "low"] },
  move: { type: "select", default: "own", options: ["none", "blink", "hop", "tilt", "wiggle", "look", "own"] },
});

const moods = ["idle", "working", "offline", "parked"] as const;
const tones = ["green", "blue", "violet", "teal", "rose"] as const;

export default definePage({
  title: "Face",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [240, 140], ...params.frame((p) => <Stage row><Face tone={p.tone as any} look={{ shape: p.shape, top: p.top, side: p.side, skin: p.skin, eyes: p.eyes, move: p.move } as any} mood={p.mood as any} size={p.size} badge={p.badge} worker={p.worker || undefined} /></Stage>) },
    {
      id: "moods",
      title: "Moods × tones",
      titleZh: "表情 × 颜色",
      category: "state",
      size: [360, 320],
      render: () => (
        <Stage gap={16}>
          <Each of={[...tones]}>{(t) => <Stage row gap={16}><Each of={[...moods]}>{(m) => <Face tone={t()} mood={m()} size={40} />}</Each></Stage>}</Each>
        </Stage>
      ),
    },
    {
      id: "parts",
      title: "Badge and worker",
      titleZh: "角标和 worker 编号",
      category: "state",
      size: [360, 120],
      render: () => (
        <Stage row gap={20}>
          <Face tone="blue" mood="working" size={44} badge />
          <Face tone="blue" mood="working" size={24} worker={1} />
          <Face tone="blue" mood="parked" size={24} worker={2} />
          <Face tone="green" mood="idle" size={16} badge />
        </Stage>
      ),
    },
  ],
});
