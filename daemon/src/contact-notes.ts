// What an agent keeps of each contact and each group: a note apart, among its
// own, named by their id, so that later a conversation with someone else in it
// can be given that one note and no other. For now the one conversation an
// agent has reads and writes all of them.
//
// A contact's id is what the kit knows them by: the name the owner gave them,
// which stays theirs. The note goes when the contact is removed (`desk.ts`), so
// one added again under the name begins with none.
//
// They are never private, whatever the agent's own notes are (`mounts.ts`): each
// is about the ones it is told by, and is written in the turns they speak in.

/** As a part of a note's path. */
const part = (id: string) => id.replace(/[%/\\\0]/g, encodeURIComponent);

export const contactNote = (contact: string) => `notes/c-${part(contact)}.md`;
export const groupNote = (stream: string) => `notes/g-${part(stream)}.md`;
/** Whether a note of an agent's own is of one of these. */
export const isAudienceNote = (key: string) => /^notes\/[cg]-[^/]+\.md$/.test(key);

/** Read by the model only. */
export const ABOUT_CONTACTS = `What you learn about a contact or a group goes into a note of its own among your notes: \`${contactNote("<name>")}\`, by the name contact_list has for them, and for a conversation with several people \`${groupNote("<id>")}\`, by the id of its stream (in either write \`/\` as %2F, \`\\\` as %5C and \`%\` as %25). Its first line is what they are called, as a heading: \`# <name>\`. Look there before you write to them, and keep what is about them out of your other notes.`;
