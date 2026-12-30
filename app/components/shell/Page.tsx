// A page of the app: one scroll with the page's sides and the room between its
// blocks. On a phone its end keeps clear of the tab bar and the home indicator,
// and what is to be done with it (`foot`) stays under the thumb.
import { safeArea, Scroll, type ScrollRef, token, View } from "nsh";

import { Button } from "../base/Button";
import { padX, phone } from "../theme";
import { type Act, Around } from "./Stack";

export function Page(props: { children: any; /** Between its blocks; 24 by default. */ gap?: number; /** What to do with what it shows, on a phone: whole-width buttons at the bottom. */ foot?: Act[]; onScroller?: (r: ScrollRef) => void }) {
  const around = Around();
  const acts = () => (phone() ? (props.foot ?? []) : []);
  return (
    <>
      <Scroll
        ref={(r: ScrollRef) => props.onScroller?.(r)}
        class="flex-1"
        contentStyle={{ gap: phone() ? 16 : (props.gap ?? 24), paddingHorizontal: padX(), paddingTop: phone() ? 8 : props.gap === 16 ? 24 : 32, paddingBottom: phone() ? (acts().length ? 24 : (around?.foot() ?? safeArea().bottom + 24)) : 40 }}
      >
        {props.children}
      </Scroll>
      <If when={acts().length}>
        <Foot acts={acts()} />
      </If>
    </>
  );
}

/** A screen's actions, whole-width, over the home indicator. */
export function Foot(props: { acts: Act[] }) {
  return (
    <View class="gap-2" style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: safeArea().bottom + 8, borderTopWidth: 1, borderColor: token("border"), backgroundColor: token("background") }}>
      <Each of={props.acts} key={(a) => a.label}>
        {(a) => <Button large kind={a().tone === "danger" ? "danger" : a().tone === "strong" ? "primary" : "secondary"} label={a().label} name={a().name} onPress={() => a().onPress()} />}
      </Each>
    </View>
  );
}
