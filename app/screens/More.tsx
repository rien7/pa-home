// 更多, on a phone: the sections that are no tab, in the groups the sidebar has
// them in, each with its count; the whole row leads there.
import { Text, token, View } from "nsh";

import { Group, Icon, num, Page, Row, type ShellSection, type } from "../components";

export function MorePage(props: { sections: ShellSection[]; footer: string; onSection: (id: string) => void }) {
  const groups = () => [...new Set(props.sections.map(groupOf))];
  return (
    <Page>
      <Each of={groups()} key={(g) => g}>
        {(g) => (
          <Group title={g()}>
            <Each of={props.sections.filter((x) => groupOf(x) === g())} key={(x) => x.id}>
              {(x, i) => (
                <Row first={i() === 0} onPress={() => props.onSection(x().id)}>
                  <Icon name={x().icon} size={20} />
                  <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{x().label}</Text>
                  <If when={x().count}>
                    <Text style={{ ...type.caption, ...num, color: x().urgent ? token("wait") : token("muted-foreground"), fontWeight: x().urgent ? "600" : "400" }}>{x().count}</Text>
                  </If>
                </Row>
              )}
            </Each>
          </Group>
        )}
      </Each>
      <View class="flex-row items-center justify-center gap-2">
        <Icon name="bridges" size={14} color={token("muted-foreground")} />
        <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1 }}>{props.footer}</Text>
      </View>
    </Page>
  );
}

/** What is small at the sidebar's foot is to set things up. */
const groupOf = (x: ShellSection) => (x.foot ? "设置" : (x.group ?? ""));
