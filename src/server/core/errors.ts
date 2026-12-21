import type { ErrorCode } from "@/contracts/v1";

const statusByCode: Record<ErrorCode, number> = {
  AUTH_REQUIRED: 401,
  ACCESS_DENIED: 403,
  NOT_FOUND: 404,
  INVALID_REQUEST: 422,
  INVALID_TERMS: 422,
  ABOVE_BUDGET: 422,
  QUOTE_EXPIRED: 422,
  ALREADY_JOINED: 409,
  FULL: 409,
  CLOSED: 409,
  STALE_VERSION: 409,
  KEY_REUSED: 409,
  PAYMENT_FAILED: 503,
  UNAVAILABLE: 503,
};

export class CoreError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly retryable = false) {
    super(message);
    this.name = "CoreError";
    this.status = statusByCode[code];
  }
}

export function asCoreError(error: unknown): CoreError {
  if (error instanceof CoreError) return error;
  if (error instanceof Error && /SQLITE_BUSY|database is locked/i.test(error.message)) {
    return new CoreError("UNAVAILABLE", "The local database is busy. Retry shortly.", true);
  }
  return new CoreError("UNAVAILABLE", "The local core service could not complete this request.", true);
}
