// What the app kept while it had a placeholder for an id. Its storage is a
// directory named by the id, so the first start under the new one finds
// nothing of its own and reads the old directory once: nsh's file
// (`storage.json`, everything at one time) and the changes after it
// (`storage.log`, one a line). The old one is left as it is.
import { readFile } from "fs/promises";
import process from "process";

const ID = "com.example.pahome";

/** What was kept under `key`; null: nothing, or nothing that can be read. */
export async function keptBefore(key: string): Promise<string | null> {
  if (!process.dataDir) return null;
  const dir = `${process.dataDir.replace(/[\\/][^\\/]*[\\/]?$/, "")}/${ID}`;
  const read = (name: string) => readFile(`${dir}/${name}`, "utf8").catch(() => null);
  let kept: unknown = null;
  try {
    kept = (JSON.parse((await read("storage.json")) ?? "{}") as Record<string, unknown>)[key] ?? null;
  } catch {
    // Damaged: the log may still say it.
  }
  for (const line of ((await read("storage.log")) ?? "").split("\n"))
    try {
      const [did, of, value] = JSON.parse(line) as unknown[];
      if (did === "clear" || (did === "remove" && of === key)) kept = null;
      else if (did === "set" && of === key) kept = value;
    } catch {
      // The end of the file, or a line cut short by a crash.
    }
  return typeof kept === "string" ? kept : null;
}
