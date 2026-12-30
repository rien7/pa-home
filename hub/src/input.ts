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

export function number(i: Input, field: string, least: number, most: number): number {
  const v = i[field];
  if (typeof v !== "number" || !Number.isInteger(v) || v < least || v > most) throw wrong(field, `a whole number from ${least} to ${most} is expected`);
  return v;
}

export function oneOf<T extends string>(i: Input, field: string, of: readonly T[]): T {
  const v = i[field];
  if (!of.includes(v as T)) throw wrong(field, `expected: ${of.join(", ")}`);
  return v as T;
}

/** Where a page begins, and how long it is at most. */
export const page = (i: Input): { after: number; limit: number } => ({
  after: i.after === undefined ? 0 : number(i, "after", 0, Number.MAX_SAFE_INTEGER),
  limit: i.limit === undefined ? 100 : number(i, "limit", 1, 500),
});

/** A topic at an ntfy server, by TLS; in the clear only on this machine. */
export function topic(i: Input, field: string): string {
  const v = text(i, field, 500);
  const u = URL.parse(v);
  if (!u || !(u.protocol === "https:" || (u.protocol === "http:" && u.hostname === "127.0.0.1")) || u.username || u.password || !/^\/[A-Za-z0-9_-]{1,64}$/.test(u.pathname) || /[?#]/.test(v)) throw wrong(field, "https://<an ntfy server>/<topic> is expected");
  return u.href;
}

/** What is shown, with a place for the number. */
export function template(i: Input, field: string): string {
  const v = text(i, field, 400);
  if ([...v].length > 200 || !v.includes("{count}")) throw wrong(field, "1 to 200 characters with {count} among them are expected");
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
