// 「它是谁」: who an agent is, given whole in every conversation of its. What the
// owner wrote there binds it; the rest it writes itself; the note stays.
import { afterEach, expect, test } from "bun:test";
import { SELF_NOTE } from "../../protocol/src/index.ts";
import { allDown, lines, type Up, up, write } from "./up.ts";

afterEach(allDown);

const HOME = "home:work";
const MUM = "c:妈妈";
const hosted = (u: Up) => u.host.agents().find((a) => a.row.id === "work")!.hosted!;
const given = (t: { system: string; input: string }) => `${t.system}${t.input}`;
/** A turn of the owner's conversation, answered. */
const turn = async (u: Up) => given(await u.turn((call) => call("message_post", { text: "好" })));

test("it is told who it is: its name, the owner's, and all the note says, at every turn", async () => {
  const u = await up();
  const first = await turn(u);
  expect(first).toContain("You are Work, the personal agent of Owner.");
  expect(first).toContain(`${SELF_NOTE}: nothing is written there yet.`);
  const many = Array.from({ length: 40 }, (_, i) => `- 第 ${i + 1} 条：说话简短，不用感叹号`);
  for (const line of many) expect(await write(u, HOME, line, SELF_NOTE)).toEqual({ ok: true });
  const next = await turn(u);
  for (const line of many) expect(next).toContain(line);
  // The owner goes by another name now: it knows at its next turn.
  expect(await u.send({ kind: "owner_update", name: "小王" })).toEqual({ ok: true });
  expect(await turn(u)).toContain("You are Work, the personal agent of 小王.");
});

test("what the owner wrote there it cannot change; its own lines it writes; the note stays", async () => {
  const u = await up();
  expect(await write(u, HOME, "- 叫我老板", SELF_NOTE)).toEqual({ ok: true });
  const { did } = await u.turn(async (call) => [
    await call("memory_edit", { key: SELF_NOTE, old: "叫我老板", new: "叫我小王" }),
    await call("memory_delete", { key: SELF_NOTE }),
    await call("memory_edit", { key: SELF_NOTE, old: "- 叫我老板", new: "- 叫我老板\n- 回答先给结论" }),
  ]);
  expect(did[0]).toMatchObject({ ok: false });
  expect(did[1]).toMatchObject({ ok: false, text: expect.stringContaining("who you are") });
  expect(did[2]).toMatchObject({ ok: true });
  expect(await lines(u, HOME)).toEqual([`${SELF_NOTE} - 叫我老板`, `${SELF_NOTE} - 回答先给结论`]);
  const theirs = (await u.desk.memory(HOME)).notes.find((n) => n.key === SELF_NOTE)!.lines.flatMap((l) => (l.kind === "text" && l.via ? [[l.text, l.via.kind]] : []));
  expect(theirs).toEqual([["- 叫我老板", "owner"], ["- 回答先给结论", "turn"]]);
  // It is who it is for as long as it is: it never goes stale.
  expect(hosted(u).memory.space().policy.health.staleDaysOf?.[SELF_NOTE]).toBe(Number.POSITIVE_INFINITY);
});

test("in a conversation with a contact it is who it is too", async () => {
  const u = await up();
  expect(await u.send({ kind: "contact_save", agent: "work", contact: { name: "妈妈", description: "", kind: "person", identities: [{ bridge: "telegram", id: "8" }] } })).toEqual({ ok: true });
  expect(await write(u, HOME, "- 对长辈说话客气些", SELF_NOTE)).toEqual({ ok: true });
  const mum = async () => void (await hosted(u).inbox.append("contact:telegram:8", { author: "妈妈", body: { text: "在吗" }, mentions: ["work"] }, { basis: null }));
  const there = given(await u.turn(undefined, "work", mum, MUM));
  expect(there).toContain("You are Work, the personal agent of Owner.");
  expect(there).toContain("- 对长辈说话客气些");
});
