import { Text, token } from "nsh";
import { createNavStack, NavStack } from "nsh/base";
import { Group, Page, PhoneScreen, PhoneShell, type PhoneTab, Row, type, type Who } from "../../components";
import { definePage } from "../seji";

const tabs: PhoneTab[] = [
  { id: "now", label: "现在", icon: "now", count: 3 },
  { id: "streams", label: "对话", icon: "streams", count: 128 },
  { id: "tasks", label: "任务", icon: "tasks" },
  { id: "reminders", label: "提醒", icon: "reminders" },
  { id: "more", label: "更多", icon: "more" },
];
const who = (label: string): Who => ({ on: "work", choices: [{ id: "all", label: "全部" }, { id: "work", label, badge: true }], onPick: () => {}, onAdd: () => {} });
const Shell = (props: { deep?: boolean; name?: string; title?: string }) => {
  const stack = createNavStack(["one"]);
  return (
    <PhoneShell tabs={tabs} on="now" onTab={() => {}} deep={!!props.deep}>
      {() => (
        <NavStack state={stack} style={{ flex: 1 }}>
          {() => (
            <PhoneScreen title={props.title ?? "现在"} root={!props.deep} large={!props.deep} who={props.deep ? undefined : who(props.name ?? "工作 PA")} onBack={() => {}}>
              <Page foot={props.deep ? [{ label: "停止任务", tone: "danger", onPress: () => {} }] : []}>
                <Group title="页面内容">
                  <Row first onPress={() => {}}><Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>一行</Text></Row>
                </Group>
              </Page>
            </PhoneScreen>
          )}
        </NavStack>
      )}
    </PhoneShell>
  );
};

export default definePage({
  title: "PhoneShell",
  description: "With PhoneScreen and Page: a phone's tabs, a screen of one, its actions at the foot. The bars here are those of a browser (DrawnBars); on iOS and Android they are the system's.",
  descriptionZh: "和 PhoneScreen、Page 一起：手机的标签、标签里的一屏、屏底的操作。这里的栏是浏览器里画的（DrawnBars）；iOS 和安卓上是系统的。",
  frames: [
    { id: "default", title: "A tab's own screen", titleZh: "标签自己的一屏", category: "state", size: [390, 640], render: () => <Shell /> },
    { id: "pushed", title: "A screen over it, with its actions", titleZh: "推进去的一屏，带操作", category: "state", size: [390, 640], render: () => <Shell deep title="任务" /> },
    { id: "worst-case", title: "Worst case: long names", titleZh: "极端内容：名字很长", category: "content", size: [390, 640], render: () => <Shell name="一个名字特别长的 agent，长到按钮放不下" /> },
  ],
});
