import { expect, test } from "nsh/test";

import type { Command, Snapshot } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { mini, usual } from "../data/fixture";
import { mergedDesk } from "../data/hosts";
import { copiesOf } from "../data/mine";

const at = (s: Snapshot, over: Partial<Snapshot["settings"]>, setAt: Snapshot["setAt"], name?: string): Snapshot => ({ ...s, owner: { ...s.owner, ...(name ? { name } : {}) }, settings: { ...s.settings, ...over }, setAt });

test("the newest of what is the owner's own is copied to the others, with when it was set", () => {
  const here = at(usual, { timeZone: "Asia/Shanghai", quiet: { from: 1380, to: 480 } }, { timeZone: 100, quiet: 300 }, "我");
  const there = at(mini, { timeZone: "Asia/Tokyo" }, { timeZone: 200, name: 50 }, "小林");
  expect(copiesOf([{ key: "", s: here }, { key: "h1", s: there }])).toEqual([
    // Never set here: the one set there is newer.
    { key: "", command: { kind: "owner_update", name: "小林", at: 50 } },
    { key: "", command: { kind: "settings_update", settings: { timeZone: "Asia/Tokyo" }, at: 200 } },
    { key: "h1", command: { kind: "settings_update", settings: { quiet: { from: 1380, to: 480 } }, at: 300 } },
  ]);
  // Taken back to its default is a value like any other.
  expect(copiesOf([{ key: "", s: at(usual, {}, { language: 9 }) }, { key: "h1", s: at(mini, { language: "en" }, { language: 5 }) }])).toEqual([{ key: "h1", command: { kind: "settings_update", settings: { language: null }, at: 9 } }]);
});

test("where none says when, this machine's is the one; set at once, the one a daemon takes; one too old to keep times is left", () => {
  const unset = [{ key: "", s: at(usual, { timeZone: "Asia/Shanghai" }, {}) }, { key: "h1", s: at(mini, { timeZone: "Asia/Tokyo" }, {}) }];
  expect(copiesOf(unset)).toEqual([{ key: "h1", command: { kind: "settings_update", settings: { timeZone: "Asia/Shanghai" }, at: 1 } }]);
  const tie = [{ key: "", s: at(usual, { timeZone: "Asia/Shanghai" }, { timeZone: 7 }) }, { key: "h1", s: at(mini, { timeZone: "Asia/Tokyo" }, { timeZone: 7 }) }];
  expect(copiesOf(tie)).toEqual([{ key: "", command: { kind: "settings_update", settings: { timeZone: "Asia/Tokyo" }, at: 7 } }]);
  const old = { ...at(mini, { timeZone: "Asia/Tokyo" }, {}), setAt: undefined };
  expect(copiesOf([{ key: "", s: at(usual, { timeZone: "Asia/Shanghai" }, { timeZone: 7 }) }, { key: "h1", s: old }])).toEqual([]);
  // The same everywhere: nothing to do.
  expect(copiesOf([unset[0]!, { key: "h1", s: at(mini, { timeZone: "Asia/Shanghai" }, {}) }])).toEqual([]);
});

test("a change of the owner's own goes to one computer, the others get it as a copy, once; a computer's own goes where it is sent", async () => {
  const got: string[] = [];
  const played = (key: string, s: Snapshot) => ({ ...fixedDesk(s), command: async (c: Command) => (got.push(`${key || "here"}: ${JSON.stringify(c)}`), { ok: true as const }) });
  const here = played("", at(usual, { timeZone: "Asia/Shanghai" }, { timeZone: 10 }));
  const there = played("h1", at(mini, { timeZone: "Asia/Tokyo" }, { timeZone: 20 }));
  const desk = mergedDesk({ all: () => [{ key: "", name: "这台电脑", desk: here }, { key: "h1", name: "家里的 Mac mini", desk: there }] });
  desk.snapshot();
  await new Promise((r) => setTimeout(r, 0));
  expect(got).toEqual(['here: {"kind":"settings_update","settings":{"timeZone":"Asia/Tokyo"},"at":20}']);
  await desk.command({ kind: "settings_update", settings: { language: "en" } });
  await desk.command({ kind: "owner_update", name: "小林" });
  expect(got.slice(1)).toEqual(['here: {"kind":"settings_update","settings":{"language":"en"}}', 'here: {"kind":"owner_update","name":"小林"}']);
});
