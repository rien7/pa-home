import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash, createHmac, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import app from "../app/nsh.json";
import daemon from "../daemon/package.json";
import { type Bucket, check, configured, feedOf, publicOf, s3Bucket, upload } from "./release.ts";

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const b64 = (x: string) => Buffer.from(x, "base64url").toString("base64");
  return { public: b64(publicKey.export({ format: "jwk" }).x!), secret: b64(privateKey.export({ format: "jwk" }).d!) };
};

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pa-home-release-test-"));
  for (const f of ["pa-home-1.1.0-linux-x86_64.tar.gz", "pa-home-1.1.0-macos-aarch64.tar.gz", "latest.json", "latest.json.sig"]) writeFileSync(join(dir, f), `made up: ${f}`);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("the app and the daemon it ships are one version", () => {
  expect(daemon.version).toBe(app.version);
  // Set by the owner's release, never here.
  expect(app).not.toHaveProperty("updater");
  // Without it nsh drops the restart into the new version with a line in the log, and the old one runs on.
  expect(app.capabilities.application).toBe(true);
});

test("a tag is a version, and what it is of says the same", () => {
  expect(check("refs/tags/v1.2.3", "1.2.3", "1.2.3")).toBe("1.2.3");
  expect(() => check("v1.2.3", "1.2.2", "1.2.3")).toThrow("app/nsh.json says 1.2.2, the tag 1.2.3");
  expect(() => check("v1.2.3", "1.2.3", "1.2.2")).toThrow("daemon/package.json says 1.2.2");
  expect(() => check("latest", "1.2.3", "1.2.3")).toThrow("is no version");
});

test("the source goes into nsh.json, and nothing else of it changes", () => {
  const { public: key } = pair();
  const made = JSON.parse(configured(JSON.stringify({ ...app, updater: { url: "old" } }), "https://updates.example.com/pa-home/", `${key}\n`));
  expect(made).toEqual({ ...app, updater: { url: "https://updates.example.com/pa-home/latest.json", publicKey: key } });
  expect(feedOf("https://updates.example.com/pa-home/latest.json")).toBe("https://updates.example.com/pa-home");
  for (const bad of ["http://updates.example.com", "updates.example.com", "https://updates.example.com/?a=1", ""]) expect(() => feedOf(bad)).toThrow("not an https address");
  expect(() => configured("{}", "https://updates.example.com", "short")).toThrow("UPDATE_PUBLIC_KEY is not a key");
});

test("the public half of a key is known from the secret one", () => {
  const a = pair();
  expect(publicOf(`${a.secret}\n`)).toBe(a.public);
  expect(publicOf(pair().secret)).not.toBe(a.public);
});

test("archives go up before what names them, and a version only once", async () => {
  const there = new Map<string, string>();
  const bucket: Bucket = { exists: async (n) => there.has(n), put: async (n, _, o) => void there.set(n, `${o.type}; ${o.cache}`) };
  await upload(dir, bucket);
  expect([...there.keys()]).toEqual(["pa-home-1.1.0-linux-x86_64.tar.gz", "pa-home-1.1.0-macos-aarch64.tar.gz", "latest.json.sig", "latest.json"]);
  expect(there.get("latest.json")).toBe("application/json; no-cache");
  expect(there.get("pa-home-1.1.0-linux-x86_64.tar.gz")).toContain("immutable");
  await expect(upload(dir, bucket)).rejects.toThrow("raise the version");
});

test("the bucket is spoken to as S3 has it: signed, in its directory", async () => {
  const put: { path: string; type: string | null; cache: string | null; body: string }[] = [];
  const hmac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s).digest();
  /** The signature of a presigned request, worked out again. */
  const right = (req: Request) => {
    const u = new URL(req.url);
    const q = [...u.searchParams].filter(([k]) => k !== "X-Amz-Signature").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).sort().join("&");
    const at = u.searchParams.get("X-Amz-Date")!;
    const scope = `${at.slice(0, 8)}/auto/s3/aws4_request`;
    const canon = [req.method, u.pathname, q, `host:${u.host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
    const key = ["auto", "s3", "aws4_request"].reduce<Buffer>((k, s) => hmac(k, s), hmac("AWS4the-secret", at.slice(0, 8)));
    return hmac(key, ["AWS4-HMAC-SHA256", at, scope, createHash("sha256").update(canon).digest("hex")].join("\n")).toString("hex") === u.searchParams.get("X-Amz-Signature");
  };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url);
      if (req.method === "HEAD") return new Response(null, { status: put.some((p) => p.path === pathname) ? 200 : 404 });
      if (req.method !== "PUT" || !right(req)) return new Response("SignatureDoesNotMatch", { status: 403 });
      put.push({ path: pathname, type: req.headers.get("content-type"), cache: req.headers.get("cache-control"), body: await req.text() });
      return new Response();
    },
  });
  const was = { ...process.env };
  Object.assign(process.env, { S3_ENDPOINT: `http://127.0.0.1:${server.port}`, S3_BUCKET: "releases", S3_PREFIX: "/pa-home/", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "the-secret" });
  try {
    await upload(dir, s3Bucket());
    expect(put.map((p) => p.path)).toEqual(["pa-home-1.1.0-linux-x86_64.tar.gz", "pa-home-1.1.0-macos-aarch64.tar.gz", "latest.json.sig", "latest.json"].map((f) => `/releases/pa-home/${f}`));
    expect(put.at(-1)).toEqual({ path: "/releases/pa-home/latest.json", type: "application/json", cache: "no-cache", body: "made up: latest.json" });
    process.env.S3_SECRET_ACCESS_KEY = "another";
    await expect(s3Bucket().put("x", join(dir, "latest.json"), { type: "a/b", cache: "no-cache" })).rejects.toThrow("403");
    delete process.env.S3_BUCKET;
    expect(() => s3Bucket()).toThrow("S3_BUCKET is not set");
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in was)) delete process.env[k];
    server.stop(true);
  }
});
