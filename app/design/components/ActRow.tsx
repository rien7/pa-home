import { Text, token, View } from "nsh";
import { ActRow, Face, ItemRow, Screens, type } from "../../components";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const rules = [
  { title: "早上说今天的会", line: "工作日 08:30 · 下次 明天 08:30" },
  { title: "来了房东的信就说一声，写明是哪一件、要不要回、最晚什么时候", line: "房东来信时 · 做过 12 次" },
];
const Words = (props: { title: string; line: string }) => (
  <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
    <Text style={{ ...type.body, color: token("foreground") }}>{props.title}</Text>
    <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.line}</Text>
  </View>
);
const List = () => (
  <Stage card gap={0}>
    <Each of={rules}>
      {(r, i) => (
        <ActRow title={r().title} first={i() === 0} top acts={[{ label: "停下", onPress: () => {} }, { label: "删掉", tone: "danger", onPress: () => {} }]}>
          <Face tone="blue" mood="idle" size={20} />
          <Words {...r()} />
        </ActRow>
      )}
    </Each>
    <ItemRow title="小林" first={false} acts={[{ label: "移除", tone: "danger", onPress: () => {} }]} brief={() => <Words title="小林" line="在手机上，列表里是简短的一行" />}>
      <Words title="小林" line="在桌面上，整个都在列表里" />
    </ItemRow>
  </Stage>
);

export default definePage({
  title: "ActRow",
  description: "What can be done with a row's item: words at its end on a desktop; on a phone the row opens the item, and they are at the foot of its screen (the phone page).",
  descriptionZh: "对一行能做的事：桌面上是行尾的几个字；手机上点开这一行，操作在那一屏的屏底（见「手机」页）。",
  frames: [
    { id: "default", title: "On a desktop", titleZh: "桌面", category: "state", size: [560, 200], render: () => <List /> },
    { id: "narrow", title: "On a phone", titleZh: "手机", category: "state", size: [390, 640], render: () => <Screens.Provider value={{ open: () => {}, close: () => {} }}><List /></Screens.Provider> },
  ],
});
