// What an agent keeps of each contact and each group: a note apart, among its
// own, named by their id. The conversation with them (`sessions.ts`) has that
// one note and no other, and writes it; the one with the owner has all of them.
// Who a line is from is known by whose turn wrote it: one written in the
// conversation with them is in their words (`outside.ts`).
//
// A contact's id is what the kit knows them by: the name the owner gave them,
// which stays theirs. The note goes when the contact is removed (`desk.ts`), so
// one added again under the name begins with none.
//
// They are never private, whatever the agent's own notes are (`mounts.ts`): each
// is about the ones it is told by, and is written in the turns they speak in.

/** As a part of a note's path. */
export const part = (id: string) => id.replace(/[%/\\\0]/g, encodeURIComponent);

export const contactNote = (contact: string) => `notes/c-${part(contact)}.md`;
export const groupNote = (stream: string) => `notes/g-${part(stream)}.md`;
/** Whether a note of an agent's own is of one of these. */
export const isAudienceNote = (key: string) => /^notes\/[cg]-[^/]+\.md$/.test(key);

/** Read by the model only. */
export const ABOUT_CONTACTS = `You have a conversation of its own with each contact and each group, apart from this one: it answers them, knows nothing of what is said here, and nothing of it is here unless you read it. When the owner wants a contact told something, write it with contact_send: that conversation is told what you wrote. What is known of a contact or a group is in a note of its own among your notes: \`${contactNote("<name>")}\`, by the name contact_list has for them, and for a conversation with several people \`${groupNote("<id>")}\`, by the id of its stream (in either write \`/\` as %2F, \`\\\` as %5C and \`%\` as %25). Its first line is what they are called, as a heading: \`# <name>\`. Look there before you write to them, and keep what is about them out of your other notes.`;
