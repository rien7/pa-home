// The app's one source: the daemon's latest Snapshot, the state of the link to
// it, and the commands it takes. Screens read a `Desk`; the live one follows
// the daemon over a WebSocket and reconnects when it drops, a fixed one
// (design frames, tests) holds a snapshot and records commands.
import { signal } from "nsh";

import type { Command, CommandResult, MemoryView, Message, ServerEvent, Snapshot } from "../../protocol/src/index.ts";

export type Link = "connecting" | "live" | "down";

export interface Desk {
  snapshot: () => Snapshot | null;
  link: () => Link;
  /** Where the daemon is, to say so when it cannot be reached. */
  url: string;
  command(c: Command): Promise<CommandResult>;
  history(agent: string, stream: string, limit?: number): Promise<Message[]>;
  /** One agent's notes in full; null when they cannot be read. */
  memory(agent: string): Promise<MemoryView | null>;
  close(): void;
}

export function liveDesk(url = "http://127.0.0.1:4319"): Desk {
  const snapshot = signal<Snapshot | null>(null);
  const link = signal<Link>("connecting");
  let ws: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const open = () => {
    if (closed) return;
    const socket = new WebSocket(`${url.replace(/^http/, "ws")}/events`);
    ws = socket;
    socket.onopen = () => link.set("live");
    socket.onmessage = (e) => {
      const ev = JSON.parse(String(e.data)) as ServerEvent;
      if (ev.kind === "snapshot") snapshot.set(ev.snapshot);
    };
    socket.onclose = () => {
      if (ws !== socket) return;
      link.set("down");
      if (!closed) retry = setTimeout(open, 1500);
    };
  };
  open();

  return {
    snapshot,
    link,
    url,
    async command(c) {
      try {
        const res = await fetch(`${url}/command`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(c) });
        return (await res.json()) as CommandResult;
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    async history(agent, stream, limit = 50) {
      const q = `agent=${encodeURIComponent(agent)}&stream=${encodeURIComponent(stream)}&limit=${limit}`;
      const res = await fetch(`${url}/history?${q}`);
      if (!res.ok) return [];
      return (await res.json()) as Message[];
    },
    async memory(agent) {
      try {
        const res = await fetch(`${url}/memory?agent=${encodeURIComponent(agent)}`);
        return res.ok ? ((await res.json()) as MemoryView) : null;
      } catch {
        return null;
      }
    },
    close() {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    },
  };
}

/** A desk that holds one snapshot: for design frames and tests. Commands are recorded and succeed. */
export function fixedDesk(s: Snapshot, messages: Record<string, Message[]> = {}, memory: Record<string, MemoryView> = {}): Desk & { sent: Command[] } {
  const sent: Command[] = [];
  return {
    snapshot: () => s,
    link: () => "live",
    url: "fixture",
    sent,
    async command(c) {
      sent.push(c);
      return { ok: true };
    },
    async history(agent, stream) {
      return messages[`${agent}/${stream}`] ?? [];
    },
    async memory(agent) {
      return memory[agent] ?? null;
    },
    close() {},
  };
}
