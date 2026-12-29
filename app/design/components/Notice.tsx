import { Notice } from "../../components/base/Notice";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  text: { type: "text", default: "生活 PA 的 Telegram 从 14:02 起连不上，那边的消息收不到" },
  status: { type: "select", default: "held", options: ["waiting", "failed", "held"] },
  act: { type: "text", default: "看联系人" },
});

export default definePage({
  title: "Notice",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [640, 100], ...params.frame((p) => <Stage><Notice status={p.status as any} text={p.text} act={p.act ? { label: p.act, press: () => {} } : undefined} /></Stage>) },
    {
      id: "kinds",
      title: "What it is about, by its glyph",
      titleZh: "用状态形状区分",
      category: "state",
      size: [640, 220],
      render: () => (
        <Stage>
          <Notice status="waiting" text="工作 PA 的 Telegram 口令失效了，那边的消息收不到" act={{ label: "看联系人", press: () => {} }} />
          <Notice status="held" text="生活 PA 的 Telegram 从 14:02 起连不上，那边的消息收不到" act={{ label: "看联系人", press: () => {} }} />
          <Notice status="failed" text="Codex：每 30 天的额度用了 100%，用完了，重新开始前它干不了活" />
        </Stage>
      ),
    },
    { id: "narrow", title: "Narrow, a long line", titleZh: "窄，一句很长", category: "state", size: [358, 140], render: () => <Stage><Notice status="held" text="名字很长很长的一个助理 PA 的 Telegram 从 14:02 起连不上，那边的消息收不到" act={{ label: "看联系人", press: () => {} }} /></Stage> },
  ],
});
