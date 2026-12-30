import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexOf } from "./plugins-index.ts";

const dir = mkdtempSync(join(tmpdir(), "pa-home-plugins-index-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("plugins/index.json is as the plugins in the repository are", () => {
  const root = join(import.meta.dir, "..", "plugins");
  expect(readFileSync(join(root, "index.json"), "utf8")).toBe(indexOf(root));
});

test("each plugin, its files but its tests, with their hashes", () => {
  mkdirSync(join(dir, "one", "test"), { recursive: true });
  mkdirSync(join(dir, "one", "bin"), { recursive: true });
  mkdirSync(join(dir, "loose"));
  writeFileSync(join(dir, "one", "plugin.json"), JSON.stringify({ name: "one", version: "1.0.0", description: "made up" }));
  writeFileSync(join(dir, "one", "bin", "run"), "#!/bin/sh\n");
  chmodSync(join(dir, "one", "bin", "run"), 0o755);
  writeFileSync(join(dir, "one", "test", "one.test.ts"), "");
  writeFileSync(join(dir, "one", ".hidden"), "");
  writeFileSync(join(dir, "loose", "README.md"), "no plugin.json");
  const made = JSON.parse(indexOf(dir));
  expect(made.plugins).toHaveLength(1);
  const one = made.plugins[0];
  expect(one).toMatchObject({ name: "one", version: "1.0.0", description: "made up", url: "one/" });
  expect(one.files.map((f: { path: string; exec?: true }) => [f.path, f.exec ?? false])).toEqual([
    ["bin/run", true],
    ["plugin.json", false],
  ]);
  expect(one.files[0].sha256).toBe(new Bun.CryptoHasher("sha256").update("#!/bin/sh\n").digest("hex"));
  writeFileSync(join(dir, "one", "plugin.json"), JSON.stringify({ name: "other", version: "1.0.0" }));
  expect(() => indexOf(dir)).toThrow('its plugin.json names it "other"');
});
