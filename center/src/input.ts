// What came in, checked by hand. Fields nobody asked for are left out, a
// `tenant` among them: whose a call is, its token says.

import { Failed } from "./failed.ts";

export type Input = Record<string, unknown>;

const wrong = (field: string, what: string) => new Failed("validation", `${field}: ${what}`, { field });

export function object(v: unknown): Input {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Failed("validation", "a JSON object is expected");
  return v as Input;
}

export function text(i: Input, field: string, most: number): string {
  const v = i[field];
  if (typeof v !== "string" || !v.trim() || v.length > most) throw wrong(field, `a text of 1 to ${most} characters is expected`);
  return v;
}

/** As the relay reads it: 22 letters, 128 bits. */
export function channel(i: Input): string {
  const v = i.channel;
  if (typeof v !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(v)) throw wrong("channel", "22 letters are expected");
  return v;
}

/** A whole number in a query; `or` when it is not there. */
export function whole(q: URLSearchParams, field: string, or: number, least: number, most: number): number {
  const v = q.get(field);
  if (v === null) return or;
  const n = /^\d{1,16}$/.test(v) ? Number(v) : -1;
  if (n < least || n > most) throw wrong(field, `a whole number from ${least} to ${most} is expected`);
  return n;
}
