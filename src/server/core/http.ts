import "server-only";
import { randomUUID } from "node:crypto";
import type {
  AdvanceDemoClockRequest,
  ApiFailure,
  ArriveTripRequest,
  CancelOrderRequest,
  CloseUnclaimedRequest,
  JoinRequest,
  QuoteRequest,
  RedeemPickupRequest,
  RestaurantDropTransitionRequest,
  TripMutationRequest,
} from "@/contracts/v1";
import { CoreError, asCoreError } from "./errors";
import { assertSameOrigin } from "./session";

export interface HandlerResult<T> {
  data: T;
  status?: number;
  headers?: HeadersInit;
}

export async function handleApi<T>(request: Request, handler: (requestId: string) => Promise<HandlerResult<T>>): Promise<Response> {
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
    const coreError = asCoreError(error);
    const body: ApiFailure = {
      requestId,
      error: { code: coreError.code, message: coreError.message, retryable: coreError.retryable },
    };
    return Response.json(body, {
      status: coreError.status,
      headers: { "Cache-Control": "no-store", "X-Request-Id": requestId },
    });
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new CoreError("INVALID_REQUEST", "Content-Type must be application/json.");
  }
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new CoreError("INVALID_REQUEST", "Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new CoreError("INVALID_REQUEST", "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function requireIdempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key")?.trim();
  if (!key || key.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(key)) {
    throw new CoreError("INVALID_REQUEST", "A valid Idempotency-Key header is required.");
  }
  return key;
}

export function requireSameOrigin(request: Request): void {
  assertSameOrigin(request);
}

export function parseQuoteRequest(body: Record<string, unknown>): QuoteRequest {
  if (body.kind === "REGULAR" && typeof body.mealId === "string" && body.mealId.length <= 128) {
    return { kind: "REGULAR", mealId: body.mealId };
  }
  if (body.kind === "DROP" && typeof body.dropId === "string" && typeof body.itemId === "string"
    && body.dropId.length <= 128 && body.itemId.length <= 128
    && (body.regularQuoteId === undefined || (typeof body.regularQuoteId === "string" && body.regularQuoteId.length <= 128))) {
    return {
      kind: "DROP",
      dropId: body.dropId,
      itemId: body.itemId,
      ...(typeof body.regularQuoteId === "string" ? { regularQuoteId: body.regularQuoteId } : {}),
    };
  }
  throw new CoreError("INVALID_REQUEST", "Quote request fields are invalid.");
}

export function parseJoinRequest(body: Record<string, unknown>): JoinRequest {
  if (typeof body.quoteId !== "string" || typeof body.itemId !== "string" || typeof body.acceptedTermsVersion !== "string"
    || body.quoteId.length > 128 || body.itemId.length > 128 || body.acceptedTermsVersion.length > 80
    || (body.rescueOfferId !== undefined && (typeof body.rescueOfferId !== "string" || body.rescueOfferId.length > 128))) {
    throw new CoreError("INVALID_REQUEST", "Join request fields are invalid.");
  }
  return {
    quoteId: body.quoteId,
    itemId: body.itemId,
    acceptedTermsVersion: body.acceptedTermsVersion,
    ...(typeof body.rescueOfferId === "string" ? { rescueOfferId: body.rescueOfferId } : {}),
  };
}

export function parseBudgetUpdate(body: Record<string, unknown>): { budgetPaise: number; expectedVersion: number } {
  if (!Number.isSafeInteger(body.budgetPaise) || !Number.isSafeInteger(body.expectedVersion)) {
    throw new CoreError("INVALID_REQUEST", "budgetPaise and expectedVersion must be integers.");
  }
  return { budgetPaise: Number(body.budgetPaise), expectedVersion: Number(body.expectedVersion) };
}

export function parseCancelOrder(body: Record<string, unknown>): CancelOrderRequest {
  if (!Number.isSafeInteger(body.expectedVersion) || typeof body.reason !== "string" || body.reason.trim().length < 1 || body.reason.length > 160) {
    throw new CoreError("INVALID_REQUEST", "expectedVersion and a short cancellation reason are required.");
  }
  return { expectedVersion: Number(body.expectedVersion), reason: body.reason.trim() };
}

export function parseAdvanceClock(body: Record<string, unknown>): AdvanceDemoClockRequest {
  if (typeof body.targetAt !== "string" || !Number.isSafeInteger(body.expectedVersion)) {
    throw new CoreError("INVALID_REQUEST", "targetAt and expectedVersion are required.");
  }
  return { targetAt: body.targetAt, expectedVersion: Number(body.expectedVersion) };
}

export function parseRestaurantTransition(body: Record<string, unknown>): RestaurantDropTransitionRequest {
  if ((body.action !== "START_PREPARING" && body.action !== "MARK_READY") || !Number.isSafeInteger(body.expectedVersion)) {
    throw new CoreError("INVALID_REQUEST", "action and expectedVersion are required.");
  }
  return { action: body.action, expectedVersion: Number(body.expectedVersion) };
}

export function parseTripMutation(body: Record<string, unknown>): TripMutationRequest {
  if (!Number.isSafeInteger(body.expectedDropVersion)) {
    throw new CoreError("INVALID_REQUEST", "expectedDropVersion must be an integer.");
  }
  return { expectedDropVersion: Number(body.expectedDropVersion) };
}

export function parseTripArrival(body: Record<string, unknown>): ArriveTripRequest {
  if (!Number.isSafeInteger(body.expectedDropVersion)) {
    throw new CoreError("INVALID_REQUEST", "expectedDropVersion must be an integer.");
  }
  const rawCost = body.actualCostPaise;
  if (rawCost !== undefined && rawCost !== null && !Number.isSafeInteger(rawCost)) {
    throw new CoreError("INVALID_REQUEST", "actualCostPaise must be an integer or null.");
  }
  return {
    expectedDropVersion: Number(body.expectedDropVersion),
    actualCostPaise: rawCost === undefined || rawCost === null ? null : Number(rawCost),
  };
}

export function parseRedeemPickup(body: Record<string, unknown>): RedeemPickupRequest {
  if (typeof body.credential !== "string" || body.credential.length < 1 || body.credential.length > 128) {
    throw new CoreError("INVALID_REQUEST", "credential is required.");
  }
  return { credential: body.credential };
}

export function parseCloseUnclaimed(body: Record<string, unknown>): CloseUnclaimedRequest {
  if (!Number.isSafeInteger(body.expectedVersion)) {
    throw new CoreError("INVALID_REQUEST", "expectedVersion must be an integer.");
  }
  return { expectedVersion: Number(body.expectedVersion) };
}

export function requirePathId(id: string): string {
  if (!id || id.length > 128 || /[\u0000-\u001f]/.test(id)) throw new CoreError("NOT_FOUND", "Resource not found.");
  return id;
}
