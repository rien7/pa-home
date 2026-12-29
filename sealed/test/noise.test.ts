import { expect, test } from "bun:test";
import type { Bytes } from "../../relay/src/frames.ts";
import { begin, type KeyPair, meet, newKey, openKey, textOf } from "../src/noise.ts";

// From the `cacophony` project's published vectors for Noise_IK_25519_AESGCM_SHA256 (public domain).
const VECTOR = {
  prologue: "4a6f686e2047616c74",
  init: "e61ef9919cde45dd5f82166404bd08e38bceb5dfdfded0a34c8df7ed542214d1",
  initE: "893e28b9dc6ca8d611ab664754b8ceb7bac5117349a4439a6b0569da977c464a",
  respPub: "31e0303fd6418d2f8c0e78b91f22e8caed0fbe48656dcf4767e4834f701b8f62",
  resp: "4a3acbfdb163dec651dfa3194dece676d437029c62a408b4c5ea9114246e4893",
  respE: "bbdb4cdbd309f1a1f2e1456967fe288cadd6f712d65dc7b7793d5e63da6b375b",
  hash: "669c8640d9e42a3cda2f232f78597ceefb01daa6e3df81181ccce6fc6b5026bf",
  messages: [
    ["4c756477696720766f6e204d69736573", "ca35def5ae56cec33dc2036731ab14896bc4c75dbb07a61f879f8e3afa4c79444e417bc55c7a8166c993356c1be41ef67818a292426f301556c7f26b21d25ddb097153891a9a956cff47b83e63ad8d701c1342c209cff1ca5ecd43402762ac249e3bd3a4c0a145fe07cb5dae28ea13a3"],
    ["4d757272617920526f746862617264", "95ebc60d2b1fa672c1f46a8aa265ef51bfe38e7ccb39ec5be34069f144808843af2ccf9972e22afc67aeafcd25162f7f98c363b7762e3e4cb7d272e39f27a5"],
    ["462e20412e20486179656b", "66acfc92e3197de166809e6d4d5d003dcc819a84bc3522ca53c9d9"],
    ["4361726c204d656e676572", "71f89aa6533a6de70b0826864dd75f60806ee40170c16290189eb3"],
    ["4a65616e2d426170746973746520536179", "4795a3423550c8bf00386bd496a3e2c76c10669d2a75ab8f79b5094c5412a25705"],
    ["457567656e2042f6686d20766f6e2042617765726b", "aa0bb39097555c918e40be82abc2b909eb79d9eb87adb07e268fc37323a6cf904fd01fb391"],
  ],
} as const;

const un = (h: string): Bytes => new Uint8Array(Buffer.from(h, "hex"));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
/** A key pair of a secret alone, as the vectors have it. */
async function pairOf(secret: string): Promise<KeyPair> {
  const pkcs8 = new Uint8Array([...un("302e020100300506032b656e04220420"), ...un(secret)]);
  const { x, d } = await crypto.subtle.exportKey("jwk", await crypto.subtle.importKey("pkcs8", pkcs8, { name: "X25519" }, true, ["deriveBits"]));
  return openKey({ x: x!, d: d! });
}

test("both sides say, byte for byte, what the published vectors say", async () => {
  const v = VECTOR;
  const [[p1, c1], [p2, c2], ...rest] = v.messages;
  expect(hex((await pairOf(v.resp)).pub)).toBe(v.respPub);
  const app = await begin({ self: await pairOf(v.init), peer: un(v.respPub), prologue: un(v.prologue), payload: un(p1), e: await pairOf(v.initE) });
  expect(hex(app.first)).toBe(c1);
  const daemon = await meet({ self: await pairOf(v.resp), prologue: un(v.prologue), first: app.first, e: await pairOf(v.respE) });
  expect([hex(daemon.peer), hex(daemon.payload)]).toEqual([hex((await pairOf(v.init)).pub), p1]);
  const there = await daemon.reply(un(p2));
  expect(hex(there.second)).toBe(c2);
  const here = await app.finish(there.second);
  expect([hex(here.payload), hex(here.hash), hex(there.hash)]).toEqual([p2, v.hash, v.hash]);
  for (const [i, [plain, sealed]] of rest.entries()) {
    const [from, to] = i % 2 ? [there, here] : [here, there];
    expect(hex(await from.out.seal(un(plain)))).toBe(sealed);
    expect(hex(await to.in.open(un(sealed)))).toBe(plain);
  }
});

const PRO = new TextEncoder().encode("p") as Bytes;
const made = async () => openKey(await newKey());

test("another daemon's key, another channel or a changed byte ends it at the first message", async () => {
  const [self, daemon, other] = [await made(), await made(), await made()];
  const { first } = await begin({ self, peer: daemon.pub, prologue: PRO });
  expect(textOf((await meet({ self: daemon, prologue: PRO, first })).peer)).toBe(textOf(self.pub));
  await expect(meet({ self: other, prologue: PRO, first })).rejects.toThrow();
  await expect(meet({ self: daemon, prologue: new Uint8Array([1]), first })).rejects.toThrow();
  for (const at of [0, 40, first.length - 1]) {
    const bad = first.slice();
    bad[at]! ^= 1;
    await expect(meet({ self: daemon, prologue: PRO, first: bad })).rejects.toThrow();
  }
  await expect(meet({ self: daemon, prologue: PRO, first: first.slice(0, 60) })).rejects.toThrow("too short");
  // A key that makes the same secret with everyone.
  await expect(begin({ self, peer: new Uint8Array(32), prologue: PRO })).rejects.toThrow();
});

test("who stands between the two cannot answer for the daemon", async () => {
  const [self, daemon, relay] = [await made(), await made(), await made()];
  const app = await begin({ self, peer: daemon.pub, prologue: PRO });
  // It has the message, and its own key; not the daemon's.
  const own = await begin({ self: relay, peer: relay.pub, prologue: PRO });
  const forged = await (await meet({ self: relay, prologue: PRO, first: own.first })).reply();
  await expect(app.finish(forged.second)).rejects.toThrow();
});

test("a message left out, repeated or put elsewhere does not open", async () => {
  const [self, daemon] = [await made(), await made()];
  const app = await begin({ self, peer: daemon.pub, prologue: PRO });
  const there = await (await meet({ self: daemon, prologue: PRO, first: app.first })).reply();
  const here = await app.finish(there.second);
  const one = await here.out.seal(new Uint8Array([1]));
  const two = await here.out.seal(new Uint8Array([2]));
  expect([...(await there.in.open(one))]).toEqual([1]);
  await expect(there.in.open(one)).rejects.toThrow();
  // The number moved on with the repeat: nothing opens from then on.
  await expect(there.in.open(two.slice(0, 5))).rejects.toThrow();
});
