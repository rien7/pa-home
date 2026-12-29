// What a relay and those who dial it say to each other. No IO: the relay, the
// daemon and the app read the same file.
//
//   daemon ──GET /v1/daemon?channel= (WebSocket, `Authorization: Bearer <the relay's key>`)──▶ relay
//   app ─────GET /v1/app?channel=    (WebSocket)────────────────────────────────────────────▶ relay
//
// An app's messages go on as they are. A daemon has one connection for all of
// its apps, so there each message says whose it is:
//   [kind, 1 byte][connection, 4 bytes, big-endian][the app's message, or the close code, 2 bytes]

export type Bytes = Uint8Array<ArrayBuffer>;

/** `beat` both ways, sent back as it came; the others are about one app. */
export const KIND = { beat: 0, open: 1, data: 2, close: 3 } as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

/** Why a connection was closed. */
export const CODE = {
  /** The other side of the channel is not there. */
  away: 4404,
  /** Not a relay's key. */
  key: 4401,
  /** The daemon does not know this app. */
  refused: 4403,
  /** Another daemon opened the same channel. */
  replaced: 4409,
  /** Too many, too often or too much at once. */
  busy: 4429,
} as const;

/** Most one message may be: a sealed one is 65535 bytes at most. */
export const MAX_MESSAGE = 65_535;
export const HEAD = 5;

export function frame(kind: Kind, conn: number, body?: Uint8Array): Bytes {
  const out = new Uint8Array(HEAD + (body?.length ?? 0));
  out[0] = kind;
  new DataView(out.buffer).setUint32(1, conn);
  if (body) out.set(body, HEAD);
  return out;
}

/** Null: it is none. */
export function unframe(m: Uint8Array): { kind: Kind; conn: number; body: Bytes } | null {
  if (m.length < HEAD || m[0]! > KIND.close) return null;
  return { kind: m[0] as Kind, conn: new DataView(m.buffer, m.byteOffset).getUint32(1), body: new Uint8Array(m.subarray(HEAD)) };
}

export const codeBody = (code: number): Bytes => new Uint8Array([code >> 8, code & 255]);
export const codeOf = (body: Uint8Array): number => (body.length >= 2 ? (body[0]! << 8) | body[1]! : 1000);

/** 22 letters: 128 bits. */
export const CHANNEL = /^[A-Za-z0-9_-]{22}$/;
