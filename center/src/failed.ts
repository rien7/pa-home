import type { ErrorCode, Failure } from "./contract.ts";

export const STATUS: Record<ErrorCode, number> = { validation: 400, unauthorized: 401, forbidden: 403, not_found: 404, conflict: 409, too_large: 413, internal: 500 };

/** Why a call is not done, as its caller is told. */
export class Failed extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Failure["error"]["details"],
  ) {
    super(message);
  }
}
