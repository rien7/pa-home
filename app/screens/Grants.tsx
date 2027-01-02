// 授权: what each agent may do without asking you, and how that came to be.
// Calls held to run on your answer come first, each with the clock its
// window runs down on; then the lasting grants, each with the answer that
// gave it and 收回 (held five seconds, like every change); then what you
// turned down lately. Calls that would widen what an agent may do are never
// granted for good, so they never show here.
import { Text, token, View } from "nsh";

import { Meta, ActRow, Card, CardHead, col, cols, Expiry, Face, Glyph, num, Page, PageHead, phone, Row, type } from "../components";
import type { GrantView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, dayWord, grantSource, grantWhat, grantWho, hm, mountThen, refusalLine, refusalWord, refusedAsks } from "../data/words";
import { AskList } from "./Asks";
import { HeldBar, heldChange } from "./hold";
import { inScope, Quiet, type Scope } from "./parts";

const keyOf = (g: GrantView) => `${g.agent}/${g.principal}/${g.what}`;

export function GrantsPage(props: { desk: Desk; scope: Scope }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const nameOf = (id: string) => agentOf(s(), id)?.name ?? id;
  const toneOf = (id: string) => agentOf(s(), id)?.tone ?? "blue";
  const onAnswer = () => s().asks.filter((a) => a.apply && inScope(props.scope, a.agent));
  const lasting = () => s().grants.filter((g) => inScope(props.scope, g.agent));
  const refused = () => refusedAsks(s()).filter((a) => inScope(props.scope, a.agent)).slice(0, 8);
  const held = heldChange();
  const revoke = (g: GrantView) => {
    const { desk } = props;
    const what = grantWhat(g, s());
    held.start(mountThen("收回", { plugin: "server", name: what }), async () => {
      const r = await desk.command({ kind: "revoke_grant", agent: g.agent, principal: g.principal, what: g.what });
      return r.ok ? `${mountThen("收回了", { plugin: "server", name: what })}：下次要用时会再问你` : r.code === "not_found" ? `${what} 已经不在了` : { failed: `没收回：${refusalWord(r)}` };
    });
  };
  const sub = () => {
    const n = lasting().length;
    const who = props.scope === "all" ? "它们" : nameOf(props.scope);
    return n ? `${who}不用问你就能做的 ${n} 件事，和怎么来的；扩大权限的请求每次都要你本人同意，不会出现在这里` : "还没有长期允许的事：每次都会先问你";
  };
  return (
    <Page>
      <PageHead title="授权" sub={sub()} />
      <HeldBar held={held} />
      <If when={onAnswer().some((a) => a.decision.state === "open")}>
        <AskList
          desk={props.desk}
          items={onAnswer()}
          title="答应后才执行"
          compact
          aside={(a) => (
            <If when={a.expiresAt}>
              <View class="flex-row items-center gap-3">
                <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground") }}>
                  已经准备好，你允许后马上执行；过期就作废
                </Text>
                <Expiry left={Math.max(0, Math.min(1, (a.expiresAt! - s().now) / (a.expiresAt! - a.at)))} until={`${dayWord(a.expiresAt!, s().now)} ${hm(a.expiresAt!)}`} />
              </View>
            </If>
          )}
        />
      </If>
      <View style={cols(960)}>
        <View style={col(1.4, 960)}>
          <Card gap={0}>
            <CardHead icon="grants" title="长期允许" count={lasting().length} />
            <If when={lasting().length} else={<Quiet text="没有。在询问里选「以后都允许」，会记在这里，随时能收回" />}>
              <Each of={lasting()} key={keyOf}>
                {(g, i) => (
                  <ActRow title="长期允许" first={i() === 0} top acts={[{ label: "收回", name: phone() ? `收回：${grantWhat(g(), s())}` : undefined, tone: phone() ? "danger" : "plain", onPress: () => revoke(g()) }]}>
                    <View style={{ paddingTop: 2 }}>
                      <Face tone={toneOf(g().agent)} look={agentOf(s(), g().agent)?.look} mood="idle" size={24} />
                    </View>
                    <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, ...num, color: token("foreground") }}>{grantWhat(g(), s())}</Text>
                      <Meta>{`${grantWho(g(), nameOf(g().agent), s())} · ${grantSource(g(), s())}`}</Meta>
                    </View>
                  </ActRow>
                )}
              </Each>
            </If>
          </Card>
        </View>
        <View style={col(1, 960)}>
          <Card gap={0}>
            <CardHead title="最近拒绝" count={refused().length} />
            <If when={refused().length} else={<Quiet text="最近没有拒绝过" />}>
              <Each of={refused()} key={(a) => `${a.agent}/${a.stream}/${a.seq}`}>
                {(a, i) => (
                  <Row first={i() === 0} top>
                    <View style={{ paddingTop: 3 }}>
                      <Glyph status="failed" size={10} />
                    </View>
                    <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{a().title}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>
                        {refusalLine(a(), s().now)}
                      </Text>
                    </View>
                    <If when={props.scope === "all"}>
                      <Face tone={toneOf(a().agent)} look={agentOf(s(), a().agent)?.look} mood="idle" size={16} />
                    </If>
                  </Row>
                )}
              </Each>
            </If>
          </Card>
        </View>
      </View>
    </Page>
  );
}
