import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { CONTRACT } from "../src/contract.ts";

/**
 * What each contract said, by its digest: the first is 1. A daemon, a relay and
 * a hub are not updated together, so every one that was in a release stays as
 * it is here. When this test fails:
 *   1. see that the change only adds (contract.ts, at its top);
 *   2. raise CONTRACT;
 *   3. put the new digest at the end. None that is there is changed.
 */
const SAID = [
  "491dbabd59716d97",
  "61476ce6dcba5cce",
];

/** All but comments and white space. */
const digest = (source: string) => createHash("sha256").update(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);

test("the contract does not change without its number", () => {
  const now = digest(readFileSync(`${import.meta.dir}/../src/contract.ts`, "utf8"));
  expect({ contract: CONTRACT, digest: now }).toEqual({ contract: SAID.length, digest: SAID.at(-1)! });
});
