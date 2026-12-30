import { afterEach, expect, test } from "bun:test";
import { allDown, answer, lines, type Up, up } from "./up.ts";

afterEach(allDown);

const HOME = "home:work";
const save = (u: Up, name: string) => u.send({ kind: "contact_save", agent: "work", contact: { name, description: "", kind: "person", identities: [] } });
const noteOf = async (u: Up, name: string) => (await u.shows((s) => s.contacts.find((c) => c.name === name), "the contact")).note;
const edit = (u: Up, key: string, ...text: string[]) => u.send({ kind: "memory_edit", project: HOME, edits: text.map((t) => ({ key, index: 0, was: null, text: t })) });

test("an agent is told where to keep what it learns of a contact or a group, and the contact says which note that is", async () => {
  const u = await up();
  await save(u, "小林");
  await save(u, "A/B 100%");
  const { system } = await u.turn();
  for (const said of ["notes/c-<name>.md", "notes/g-<id>.md", "# <name>"]) expect(system).toContain(said);
  expect([await noteOf(u, "小林"), await noteOf(u, "A/B 100%")]).toEqual(["notes/c-小林.md", "notes/c-A%2FB 100%25.md"]);
  const { did } = await u.turn(async (call) => [await call("memory_write", { key: await noteOf(u, "小林"), content: "# 小林\n\n- 周三不在\n" }), await call("memory_write", { key: await noteOf(u, "A/B 100%"), content: "# A/B 100%\n\n- 供货\n" })]);
  expect(did.map((r) => r.ok)).toEqual([true, true]);
  const { notes } = await u.desk.memory(HOME);
  expect(notes.map((n) => n.title).sort()).toEqual(["A/B 100%", "小林"]);
});

test("what the owner writes about a contact is theirs: the agent adds to it, and asks before it changes that; the log tells of the line, and takes it all back", async () => {
  const u = await up();
  await save(u, "小林");
  const key = await noteOf(u, "小林");
  expect(await edit(u, key, "# 小林", "- 对花生过敏")).toEqual({ ok: true });
  const [log] = await u.desk.actions();
  expect(log).toMatchObject({ agent: { id: "work" }, did: { kind: "memory_edit", lines: [{ was: null, text: "- 对花生过敏" }] }, undo: true });
  const { did } = await u.turn(async (call) => [await call("memory_edit", { key, old: "- 对花生过敏", new: "- 对花生过敏\n- 周三不在" }), await call("memory_edit", { key, old: "对花生过敏", new: "什么都吃" })]);
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, "denied"]);
  expect((await u.desk.memory(HOME)).notes[0]!.lines.filter((l) => l.text.trim()).map((l) => [l.text, l.protected ?? false])).toEqual([["# 小林", true], ["- 对花生过敏", true], ["- 周三不在", false]]);
  await u.turn((call) => call("memory_ask_owner", { key, old: "- 对花生过敏", new: "- 花生可以少吃" }));
  await answer(u, "allow");
  await u.shows(async () => (await lines(u, HOME)).includes(`${key} - 花生可以少吃`), "it is changed");
});

test("a note that was begun by the owner goes when that is undone", async () => {
  const u = await up();
  await save(u, "小林");
  const key = await noteOf(u, "小林");
  await edit(u, key, "# 小林", "- 对花生过敏");
  expect(await undo(u)).toEqual({ ok: true });
  expect((await u.desk.memory(HOME)).notes).toEqual([]);
});

/** Takes back the last thing that was done, and what else the log has of it. */
const undo = async (u: Up, nth = 0) => u.send({ kind: "action_undo", id: (await u.desk.actions())[nth]!.id });
const remove = (u: Up, name: string) => u.send({ kind: "contact_remove", agent: "work", name });
const did = async (u: Up) => (await u.desk.actions()).map((a) => [a.did.kind, "note" in a.did && a.did.note, !!a.undoneAt]);
/** A contact with a line of the owner's and one of the agent's, and another whose note is not touched. */
const known = async (u: Up) => {
  await save(u, "小王");
  await edit(u, "notes/c-小王.md", "# 小王");
  await save(u, "小林");
  const key = await noteOf(u, "小林");
  await edit(u, key, "# 小林", "- 对花生过敏");
  await u.turn((call) => call("memory_edit", { key, old: "- 对花生过敏", new: "- 对花生过敏\n- 周三不在" }));
  return key;
};
const OTHER = "notes/c-小王.md # 小王";

test("a contact that is removed takes their note along; both are back when that is undone, each line whose it was; one added again begins with none", async () => {
  const u = await up();
  const key = await known(u);
  const all = [OTHER, `${key} # 小林`, `${key} - 对花生过敏`, `${key} - 周三不在`].sort();
  const now = async () => (await lines(u, HOME)).sort();
  expect(await now()).toEqual(all);
  expect(await remove(u, "小林")).toEqual({ ok: true });
  expect(await now()).toEqual([OTHER]);
  expect((await did(u))[0]).toEqual(["contact_remove", true, false]);
  expect(await undo(u)).toEqual({ ok: true });
  expect(await now()).toEqual(all);
  expect((await u.see()).contacts.map((c) => c.name).sort()).toEqual(["小林", "小王"].sort());
  const { notes } = await u.desk.memory(HOME);
  expect(notes.find((n) => n.key === key)!.lines.filter((l) => l.text.trim()).map((l) => [l.text, l.protected ?? false])).toEqual([["# 小林", true], ["- 对花生过敏", true], ["- 周三不在", false]]);
  // Anew under the same name.
  await remove(u, "小林");
  await save(u, "小林");
  expect(await now()).toEqual([OTHER]);
  // One nothing was kept of is only gone.
  await remove(u, "小林");
  expect((await did(u))[0]).toEqual(["contact_remove", false, false]);
  expect(await remove(u, "没有这个人")).toMatchObject({ ok: false, code: "not_found" });
}, 20_000);

test("a contact and what was kept of them go both or not at all, and the log has nothing of what did not work", async () => {
  const u = await up();
  const key = await known(u);
  const h = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  const now = async () => ({ notes: (await u.desk.memory(HOME)).notes, contacts: (await u.see()).contacts, log: (await u.desk.actions()).length });
  const before = await now();
  expect(before.notes.map((n) => n.key)).toContain(key);
  const { removeContact } = h.channels;
  h.channels.removeContact = async () => {
    throw new Error("disk full");
  };
  expect(await remove(u, "小林")).toMatchObject({ ok: false });
  h.channels.removeContact = removeContact;
  expect(await now()).toEqual(before);
  // The note cannot be taken.
  const space = h.memory.space();
  const { apply } = space;
  space.apply = async () => {
    throw new Error("disk full");
  };
  expect(await remove(u, "小林")).toMatchObject({ ok: false });
  space.apply = apply;
  expect(await now()).toEqual(before);
  expect(await remove(u, "小林")).toEqual({ ok: true });
  expect((await did(u))[0]).toEqual(["contact_remove", true, false]);
});

test("a contact is not back over what was written about one of that name since", async () => {
  const u = await up();
  const key = await known(u);
  await remove(u, "小林");
  await u.turn((call) => call("memory_write", { key, content: "- 又写了\n" }));
  expect(await undo(u)).toMatchObject({ ok: false, code: "changed" });
  expect((await u.see()).contacts.map((c) => c.name)).toEqual(["小王"]);
  expect(await lines(u, HOME)).toContain(`${key} - 又写了`);
});

test("when it is undone that a contact was added, what was kept of them since is in the log by itself, and can be had back", async () => {
  const u = await up();
  await save(u, "小林");
  const key = await noteOf(u, "小林");
  await u.turn((call) => call("memory_write", { key, content: "# 小林\n\n- 周三不在\n" }));
  expect(await undo(u)).toEqual({ ok: true });
  expect(await lines(u, HOME)).toEqual([]);
  expect(await did(u)).toEqual([["contact_remove", true, false], ["contact_add", false, true]]);
  expect(await undo(u)).toEqual({ ok: true });
  expect(await lines(u, HOME)).toEqual([`${key} # 小林`, `${key} - 周三不在`]);
});

test("what is kept of a contact or a group is not asked about with others' words, also when the agent's own notes are private", async () => {
  const u = await up();
  await u.send({ kind: "mount_set", project: HOME, plugin: "memory", private: true });
  const id = await u.make("老房翻新");
  await u.send({ kind: "mount_set", project: id, plugin: "memory", private: true });
  const { did } = await u.turn(async (call, t) => {
    await call("project_open", { project: "老房翻新" });
    await call("message_post", { text: "好的" });
    await t.tool("WebFetch", "{}");
    const write = (key: string, more: object = {}) => call("memory_write", { key, content: "- 周三不在\n", ...more });
    return [await write("notes/c-小林.md"), await write("notes/g-contact:telegram:1.md"), await call("memory_edit", { key: "notes/c-小林.md", old: "周三", new: "周四" }), await write("notes/other.md"), await write("notes/c-小林.md", { space: "老房翻新" })];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, true, true, "held", "held"]);
});
