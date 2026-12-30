// The groups an agent reads (`channels.ts`). Each is a conversation of its own,
// which answers there with what may be known to all of them; the owner's
// conversation has all of them to read and write in, as the kit gives it, and
// here the list of them, and a tool to say how each is to be with.
//
// A group that decides itself is woken by what is said there, not only by a
// call: what comes in a while is put to it at once (the kit's screen), unless
// it is only the owner's, which their own conversation answers, and the
// agent's own. Such wakes count as the kit's own (`autoPerHour`).

import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import { defineTool, fail, ok, s } from "@rien7/agent/tools";
import type { Channels, GroupInfo } from "./channels.ts";

export const GROUP_MODE = "group_mode";

export interface GroupsPluginOptions {
  channels: Pick<Channels, "groups" | "setGroup" | "bot">;
  owner: string;
  agent: string;
}

/** Read by the model only. */
const line = (g: GroupInfo) => {
  const how = g.mode === "self" ? "reads along and decides itself when to answer" : "answers when a contact calls it";
  const who = g.people.length ? `; there: ${g.people.join("、")}` : "";
  return `- \`${g.stream}\`: ${g.name ? `「${g.name}」` : "a group"} on ${g.bridge}${g.thread === undefined ? "" : ", a topic"}; ${how}${who}`;
};

export function groupsPlugin(o: GroupsPluginOptions): AgentPlugin {
  const decides = (stream: string) => o.channels.groups().some((g) => g.stream === stream && g.mode === "self");
  return {
    name: "groups",
    runs: true,
    setup: () => ({
      classify: (item) => (item.unread > 0 && item.waitingUnread === 0 && decides(item.stream) ? "screen" : undefined),
      screen: async (items) => items.map(({ entries }) => (entries.some((e) => e.author.id !== o.owner && e.author.id !== o.agent && e.author.kind !== "system") ? "wake" : "skip")),
      run: (r) =>
        r.id !== null
          ? null
          : {
              sources: [
                {
                  id: "groups.list",
                  async blocks() {
                    const all = o.channels.groups();
                    // With a messenger that has groups, and none read yet: what would make one read.
                    if (!all.length)
                      return o.channels.bot("telegram") === null && o.channels.bot("lark") === null
                        ? []
                        : [{ id: "groups.list", source: "groups", delivery: "stable" as const, text: "You read no group yet. A group is read from when the owner adds you to it, or from when the owner or a contact calls you there (mentions you, or answers what you said); what was said there before is not kept. A group you were in before then is read once you are called there.", summary: "no groups", priority: 50 }];
                    const text = [
                      "The groups you are in and read, each a conversation of its own: there you answer with what may be known to everyone in it. From here you read them (inbox_read, by the stream) and write in them (message_post) when the owner wants something said there; what you write is then known there too. What the owner says to you in one is told you here.",
                      ...all.map(line),
                    ].join("\n");
                    return [{ id: "groups.list", source: "groups", delivery: "stable" as const, text, summary: `${all.length} groups`, priority: 50 }];
                  },
                },
              ],
              tools: [
                {
                  scope: (t: TurnScope) => t,
                  tools: [
                    defineTool({
                      name: GROUP_MODE,
                      description: "How you are with a group, as the owner wants it: `called` answers there when a contact calls you; `self` reads along and says something there when it helps, unasked; `off` stops reading it, until the owner calls you there again.",
                      input: s.object({ group: s.string({ min: 1, max: 300 }).describe("Its stream, as listed."), mode: s.enum(["called", "self", "off"]) }),
                      effect: "write",
                      run: async ({ group, mode }) => {
                        if (!o.channels.groups().some((g) => g.stream === group)) return fail("not_found", `no group ${group}`);
                        await o.channels.setGroup(group, mode);
                        return ok({ group, mode }, mode === "off" ? "It is no longer read." : "Done.");
                      },
                    }),
                  ],
                },
              ],
            },
    }),
  };
}
