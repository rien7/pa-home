// Noise_IK_25519_AESGCM_SHA256 (noiseprotocol.org, revision 34) over WebCrypto:
//
//   <- s                 the app knows the daemon's key before, from the line
//   ...
//   -> e, es, s, ss
//   <- e, ee, se
//
// Checked against the published vectors in `test/noise.test.ts`.

import type { Bytes } from "../../relay/src/frames.ts";

const NAME = "Noise_IK_25519_AESGCM_SHA256";
export const KEY = 32;
export const TAG = 16;
const X25519 = { name: "X25519" };

/** `CryptoKey`, which not every runtime's types name. */
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
export interface KeyPair {
  pub: Bytes;
  secret: Key;
}
/** A key pair as it is written down. */
export type KeptKey = { x: string; d: string };

export const textOf = (b: Uint8Array): string => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
/** Null: it is no base64url. */
export function bytesOf(t: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]*$/.test(t)) return null;
  try {
    return Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function newKey(): Promise<KeptKey> {
  const { privateKey } = (await crypto.subtle.generateKey(X25519, true, ["deriveBits"])) as { privateKey: Key };
  const { x, d } = await crypto.subtle.exportKey("jwk", privateKey);
  return { x: x!, d: d! };
}
export async function openKey({ x, d }: KeptKey): Promise<KeyPair> {
  const pub = bytesOf(x);
  if (pub?.length !== KEY) throw new Error("not a key");
  return { pub, secret: await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "X25519", x, d }, X25519, false, ["deriveBits"]) };
}

export const joined = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const sha256 = async (b: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest("SHA-256", b));

async function dh(own: KeyPair, theirs: Bytes): Promise<Bytes> {
  const out = new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: await crypto.subtle.importKey("raw", theirs, X25519, true, []) }, own.secret, 256));
  // From a key that gives everyone the same.
  if (out.every((b) => b === 0)) throw new Error("not a key");
  return out;
}

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), data));
}
async function hkdf(ck: Bytes, input: Bytes): Promise<[Bytes, Bytes]> {
  const temp = await hmac(ck, input);
  const one = await hmac(temp, new Uint8Array([1]));
  return [one, await hmac(temp, joined(one, new Uint8Array([2])))];
}

/** One direction: every message has the next number. */
export class Cipher {
  #n = 0;
  readonly #key: Promise<Key>;
  constructor(key: Bytes) {
    this.#key = crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  #next(ad: Bytes) {
    const iv = new Uint8Array(12);
    new DataView(iv.buffer).setBigUint64(4, BigInt(this.#n++));
    return { name: "AES-GCM", iv, additionalData: ad };
  }
  async seal(plain: Bytes, ad: Bytes = new Uint8Array()): Promise<Bytes> {
    const how = this.#next(ad);
    return new Uint8Array(await crypto.subtle.encrypt(how, await this.#key, plain));
  }
  /** Rejects when it was not sealed by the other side, as this message. */
  async open(sealed: Bytes, ad: Bytes = new Uint8Array()): Promise<Bytes> {
    const how = this.#next(ad);
    return new Uint8Array(await crypto.subtle.decrypt(how, await this.#key, sealed));
  }
}

/** The hash and the keys both sides come to from the same messages. */
class Shared {
  h: Bytes = new Uint8Array(KEY);
  #ck: Bytes;
  #cipher: Cipher | null = null;
  constructor() {
    this.h.set(new TextEncoder().encode(NAME));
    this.#ck = this.h;
  }
  async hash(b: Bytes) {
    this.h = await sha256(joined(this.h, b));
  }
  async key(input: Bytes) {
    const [ck, k] = await hkdf(this.#ck, input);
    this.#ck = ck;
    this.#cipher = new Cipher(k);
  }
  async seal(plain: Bytes): Promise<Bytes> {
    const sealed = await this.#cipher!.seal(plain, this.h);
    await this.hash(sealed);
    return sealed;
  }
  async open(sealed: Bytes): Promise<Bytes> {
    const plain = await this.#cipher!.open(sealed, this.h);
    await this.hash(sealed);
    return plain;
  }
  async split(): Promise<[Cipher, Cipher]> {
    const [a, b] = await hkdf(this.#ck, new Uint8Array());
    return [new Cipher(a), new Cipher(b)];
  }
}

export interface Done {
  out: Cipher;
  in: Cipher;
  /** The same on both sides, and in no other channel. */
  hash: Bytes;
  payload: Bytes;
}

const fresh = async () => openKey(await newKey());
const EMPTY: Bytes = new Uint8Array();

/** The app's side: `first` goes out, `finish` takes what comes back. `e` only for the vectors. */
export async function begin({ self, peer, prologue, payload = EMPTY, e }: { self: KeyPair; peer: Bytes; prologue: Bytes; payload?: Bytes; e?: KeyPair }): Promise<{ first: Bytes; finish(second: Bytes): Promise<Done> }> {
  const s = new Shared();
  await s.hash(prologue);
  await s.hash(peer);
  const own = e ?? (await fresh());
  await s.hash(own.pub);
  await s.key(await dh(own, peer));
  const who = await s.seal(self.pub);
  await s.key(await dh(self, peer));
  const first = joined(own.pub, who, await s.seal(payload));
  return {
    first,
    async finish(second) {
      if (second.length < KEY + TAG) throw new Error("too short");
      const re = second.slice(0, KEY);
      await s.hash(re);
      await s.key(await dh(own, re));
      await s.key(await dh(self, re));
      const said = await s.open(second.slice(KEY));
      const [out, back] = await s.split();
      return { out, in: back, hash: s.h, payload: said };
    },
  };
}

/** The daemon's side: who it is, before anything is said back. */
export async function meet({ self, prologue, first, e }: { self: KeyPair; prologue: Bytes; first: Bytes; e?: KeyPair }): Promise<{ peer: Bytes; payload: Bytes; reply(payload?: Bytes): Promise<{ second: Bytes } & Omit<Done, "payload">> }> {
  if (first.length < KEY + KEY + TAG + TAG) throw new Error("too short");
  const s = new Shared();
  await s.hash(prologue);
  await s.hash(self.pub);
  const re = first.slice(0, KEY);
  await s.hash(re);
  await s.key(await dh(self, re));
  const peer = await s.open(first.slice(KEY, KEY + KEY + TAG));
  await s.key(await dh(self, peer));
  const payload = await s.open(first.slice(KEY + KEY + TAG));
  return {
    peer,
    payload,
    async reply(said = EMPTY) {
      const own = e ?? (await fresh());
      await s.hash(own.pub);
      await s.key(await dh(own, re));
      await s.key(await dh(own, peer));
      const second = joined(own.pub, await s.seal(said));
      const [back, out] = await s.split();
      return { second, out, in: back, hash: s.h };
    },
  };
}
