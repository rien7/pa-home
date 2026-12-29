// A command the daemon does not do, with a code the app has words for.

import type { RefusalCode, RefusedField } from "../../protocol/src/index.ts";

export class Refused extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string,
    readonly field?: RefusedField,
  ) {
    super(message);
  }
}
