// Seals what is secret in `host.db` with the daemon's key (`home.ts`), as the
// kit's `sealedSecrets` does in the agents' data. That one answers later; what
// a plugin is given on a project is asked for in the middle of an assembly.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const HOW = "aes-256-gcm";
const IV = 12;
const TAG = 16;

/** `name` says what it is of: put anywhere else, it does not open. */
export function seal(key: Uint8Array, name: string, text: string): string {
  const iv = randomBytes(IV);
  const c = createCipheriv(HOW, key, iv).setAAD(Buffer.from(name));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

/** Null: it was sealed with another key, or as something else. */
export function unseal(key: Uint8Array, name: string, sealed: string): string | null {
  try {
    const all = Buffer.from(sealed, "base64url");
    const d = createDecipheriv(HOW, key, all.subarray(0, IV), { authTagLength: TAG }).setAAD(Buffer.from(name)).setAuthTag(all.subarray(IV, IV + TAG));
    return Buffer.concat([d.update(all.subarray(IV + TAG)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
