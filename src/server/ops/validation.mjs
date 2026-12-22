/**
 * Pure request & state-transition validators for Member 03 (Admin & Operations).
 * Dependency-free ES module so both Next.js runtime and Node 20 tests share it.
 */

export const PROPOSAL_DECISIONS = ["APPROVED", "CHANGES_REQUESTED", "DECLINED"];
export const TICKET_TYPES = [
  "HOLD_QUERY",
  "DELAY",
  "PICKUP_ISSUE",
  "QUALITY",
  "CANCELLATION",
  "SUPPORT",
  "OTHER",
];
export const TICKET_UPDATE_STATUSES = ["ACKNOWLEDGED", "RESOLVED"];

/**
 * Validate proposal terms before DB persistence.
 * Returns `{ ok: true }` or `{ ok: false, message }`.
 */
export function validateProposalTerms(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, message: "Proposal body must be a JSON object." };
  }
  const { minimum, capacity, cutoffAt, pickupStartAt, pickupEndAt, items } = input;
  if (!Number.isSafeInteger(minimum) || minimum <= 0) {
    return { ok: false, message: "minimum must be a positive integer." };
  }
  if (!Number.isSafeInteger(capacity) || capacity < minimum) {
    return { ok: false, message: "capacity must be an integer >= minimum." };
  }
  const cutoffMs = Date.parse(String(cutoffAt ?? ""));
  const startMs = Date.parse(String(pickupStartAt ?? ""));
  const endMs = Date.parse(String(pickupEndAt ?? ""));
  if (!Number.isFinite(cutoffMs) || !Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { ok: false, message: "cutoffAt, pickupStartAt, and pickupEndAt must be valid ISO timestamps." };
  }
  if (!(cutoffMs < startMs && startMs < endMs)) {
    return { ok: false, message: "Required ordering: cutoffAt < pickupStartAt < pickupEndAt." };
  }
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, message: "At least one proposed meal item is required." };
  }
  const seenMeals = new Set();
  for (const item of items) {
    if (!item || typeof item.mealId !== "string" || !item.mealId.trim()) {
      return { ok: false, message: "Each item requires a non-empty mealId." };
    }
    if (seenMeals.has(item.mealId)) {
      return { ok: false, message: `Duplicate mealId in proposal: ${item.mealId}.` };
    }
    seenMeals.add(item.mealId);
    if (typeof item.portion !== "string" || !item.portion.trim() || item.portion.length > 80) {
      return { ok: false, message: "Each item requires a portion description (1-80 chars)." };
    }
    if (!Number.isSafeInteger(item.customerPaise) || item.customerPaise <= 0) {
      return { ok: false, message: "customerPaise must be a positive integer." };
    }
    if (!Number.isSafeInteger(item.settlementPaise) || item.settlementPaise < 0) {
      return { ok: false, message: "settlementPaise must be a non-negative integer." };
    }
    if (item.settlementPaise > item.customerPaise) {
      return { ok: false, message: "settlementPaise cannot exceed customerPaise." };
    }
  }
  return { ok: true };
}

/**
 * Validate admin proposal decision input.
 */
export function validateProposalDecision(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, message: "Decision body must be a JSON object." };
  }
  if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) {
    return { ok: false, message: "expectedVersion must be a positive integer." };
  }
  if (!PROPOSAL_DECISIONS.includes(input.decision)) {
    return { ok: false, message: "decision must be APPROVED, CHANGES_REQUESTED, or DECLINED." };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (input.decision !== "APPROVED" && !reason) {
    return { ok: false, message: "A review reason is required when requesting changes or declining." };
  }
  if (reason.length > 500) {
    return { ok: false, message: "Review reason must be 500 characters or fewer." };
  }
  return { ok: true, reason: reason || "Approved after commercial and capacity review." };
}

/**
 * Validate support ticket creation input: exactly one of orderId or dropId.
 */
export function validateTicketCreation(input) {
  if (!input || typeof input !== "object") {
    return { ok: false, message: "Ticket body must be a JSON object." };
  }
  const hasOrder = typeof input.orderId === "string" && input.orderId.trim().length > 0;
  const hasDrop = typeof input.dropId === "string" && input.dropId.trim().length > 0;
  if (hasOrder === hasDrop) {
    return { ok: false, message: "Provide exactly one of orderId or dropId." };
  }
  if (!TICKET_TYPES.includes(input.type)) {
    return { ok: false, message: "Invalid ticket type." };
  }
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!message || message.length > 1000) {
    return { ok: false, message: "message is required (1-1000 chars)." };
  }
  const subject =
    typeof input.subject === "string" && input.subject.trim()
      ? input.subject.trim().slice(0, 120)
      : defaultSubjectForType(input.type);
  return {
    ok: true,
    orderId: hasOrder ? input.orderId.trim() : null,
    dropId: hasDrop ? input.dropId.trim() : null,
    message,
    subject,
  };
}

/**
 * Validate ticket status transition.
 */
export function validateTicketStatusTransition(currentStatus, nextStatus, resolution) {
  if (!TICKET_UPDATE_STATUSES.includes(nextStatus)) {
    return { ok: false, message: "status must be ACKNOWLEDGED or RESOLVED." };
  }
  if (currentStatus === "RESOLVED") {
    return { ok: false, message: "Resolved tickets cannot be transitioned again." };
  }
  if (nextStatus === "ACKNOWLEDGED" && currentStatus === "ACKNOWLEDGED") {
    return { ok: false, message: "Ticket is already acknowledged." };
  }
  const trimmedResolution = typeof resolution === "string" ? resolution.trim() : "";
  if (nextStatus === "RESOLVED" && !trimmedResolution) {
    return { ok: false, message: "A public resolution message is required to resolve a ticket." };
  }
  if (trimmedResolution.length > 1000) {
    return { ok: false, message: "resolution must be 1000 characters or fewer." };
  }
  return { ok: true, resolution: trimmedResolution };
}

function defaultSubjectForType(type) {
  switch (type) {
    case "HOLD_QUERY":
      return "Payment hold timing";
    case "DELAY":
      return "Kitchen delay report";
    case "PICKUP_ISSUE":
      return "Pickup issue";
    case "QUALITY":
      return "Meal quality issue";
    case "CANCELLATION":
      return "Cancellation inquiry";
    default:
      return "Support request";
  }
}
