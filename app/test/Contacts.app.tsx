// A test entry: messengers being connected, people who wrote in, and
// two agents that talked too long. A saved contact is there at once.
import { mount } from "nsh";

import { contactsLinking, contactsWrong, usual } from "../data/fixture";
import { Recorded } from "./recorded";

const life = contactsWrong.bridges.filter((b) => b.agent === "life");
const work = contactsLinking.bridges.filter((b) => b.agent === "work");

mount(() => (
  <Recorded
    snapshot={{ ...contactsWrong, bridges: [...work, ...life.map((b) => (b.bridge === "wechat" ? contactsLinking.bridges.find((x) => x.agent === "life" && x.bridge === "wechat")! : b))], strangers: usual.strangers }}
    apply={(c, s) => {
      if (c.kind === "contact_save" && c.contact.identities.some((i) => i.id === "telegram:@nobody_bot")) return { result: { ok: false, error: "Telegram knows no @nobody_bot", code: "not_found", field: "bot" } };
      if (c.kind === "contact_save") return { snapshot: { ...s, contacts: [...s.contacts.filter((x) => x.agent !== c.agent || x.name !== c.contact.name), { ...c.contact, agent: c.agent, note: `notes/c-${c.contact.name}.md` }], strangers: s.strangers.filter((x) => !c.contact.identities.some((i) => i.id === x.id)) } };
      // The agent wrote in that note a moment ago.
      if (c.kind === "memory_edit" && c.edits.some((e) => e.text === "- 太晚了")) return { result: { ok: false, error: "changed", code: "changed" } };
      return {};
    }}
  />
));
