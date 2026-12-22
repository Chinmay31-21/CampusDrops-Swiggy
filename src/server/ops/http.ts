import "server-only";
import { randomUUID } from "node:crypto";
import type { ApiFailure, ErrorCode } from "@/contracts/v1";
import { CoreError, asCoreError } from "@/server/core/errors";
import type { HandlerResult } from "@/server/core/http";

/**
 * M3-local API wrapper that safely preserves CoreError status/codes even when
 * Turbopack bundles SSR (/admin) and Route Handlers (/api/v1/ops/*) into
 * separate module chunks where `instanceof CoreError` evaluates false across
 * chunk boundaries. Genuine unexpected errors still surface as 503 UNAVAILABLE.
 */
function normalizeOpsError(error: unknown): CoreError {
  if (error instanceof CoreError) return error;
  if (
    error &&
    typeof error === "object" &&
    "name" in error &&
    (error as { name?: unknown }).name === "CoreError" &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    const candidate = error as {
      code: ErrorCode;
      message: string;
      retryable?: boolean;
    };
    return new CoreError(candidate.code, candidate.message, Boolean(candidate.retryable));
  }
  return asCoreError(error);
}

export async function handleOpsApi<T>(
  request: Request,
  handler: (requestId: string) => Promise<HandlerResult<T>>,
): Promise<Response> {
  const requestId = randomUUID();
  try {
    const result = await handler(requestId);
    const headers = new Headers(result.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Request-Id", requestId);
    return Response.json(
      { requestId, serverTime: new Date().toISOString(), data: result.data },
      { status: result.status ?? 200, headers },
    );
  } catch (error) {
    const coreError = normalizeOpsError(error);
    const body: ApiFailure = {
      requestId,
      error: {
        code: coreError.code,
        message: coreError.message,
        retryable: coreError.retryable,
      },
    };
    return Response.json(body, {
      status: coreError.status,
      headers: { "Cache-Control": "no-store", "X-Request-Id": requestId },
    });
  }
}
