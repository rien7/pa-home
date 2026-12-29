// What the daemon says goes to its terminal and to `<home>/daemon.log`, which
// is kept small: past the limit it becomes `daemon.log.1`, and the one before
// that goes. Lines carry times and facts, no message texts.

import { appendFileSync, chmodSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { scrubText } from "./scrub.ts";

const MAX = 1_000_000;

export const logPath = (home: string) => join(home, "daemon.log");

export function openLog(home: string, o: { max?: number; now?: () => Date; echo?: (line: string) => void } = {}): (line: string) => void {
  const path = logPath(home);
  const max = o.max ?? MAX;
  const now = o.now ?? (() => new Date());
  return (raw) => {
    const line = scrubText(raw);
    (o.echo ?? console.log)(line);
    try {
      let size = -1;
      try {
        size = statSync(path).size;
      } catch {
        // The first line.
      }
      if (size > max) renameSync(path, `${path}.1`);
      appendFileSync(path, `${now().toISOString()} ${line}\n`, { mode: 0o600 });
      if (size < 0) chmodSync(path, 0o600);
    } catch {
      // A full disk does not stop the agents.
    }
  };
}
