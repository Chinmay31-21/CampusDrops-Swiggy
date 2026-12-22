/**
 * Pure integer-paise economics, margin, reconciliation, and deduplication
 * helpers for Member 03 (Admin & Operations).
 *
 * Kept as dependency-free ES module (.mjs) so Node 20 can execute unit tests
 * directly even before the Next.js starter and node_modules are installed.
 */

/**
 * Format integer paise into an INR string (e.g., 10900 -> "₹109", -2000 -> "−₹20").
 * Uses Unicode minus (−) for negative display values.
 * @param {number} paise
 * @returns {string}
 */
export function formatInr(paise) {
  if (!Number.isFinite(paise)) return "Unavailable";
  const rounded = Math.round(paise);
  const absRupees = Math.abs(rounded) / 100;
  const formatted = absRupees.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(absRupees) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return rounded < 0 ? `−₹${formatted}` : `₹${formatted}`;
}

/**
 * Format an ISO timestamp string in Asia/Kolkata (IST).
 * @param {string} iso
 * @returns {string}
 */
export function formatIstTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Invalid time";
  return (
    new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .format(date)
      .toUpperCase() + " IST"
  );
}

/**
 * Compute per-meal unit contribution BEFORE fulfillment trip cost.
 * @param {{ dropTotalPaise?: number, customerPaise?: number, settlementPaise: number, taxPaise: number, supportPaise: number }} item
 * @returns {number} integer paise
 */
export function computeUnitMarginBeforeTripPaise(item) {
  const customer = item.dropTotalPaise ?? item.customerPaise ?? 0;
  return customer - item.settlementPaise - item.taxPaise - item.supportPaise;
}

/**
 * Reconcile a drop batch from immutable item definitions, captured quantities,
 * trip costs, and refunds. Never adds holds into gross or contribution.
 *
 * @param {Array<{ dropTotalPaise?: number, customerPaise?: number, settlementPaise: number, taxPaise: number, supportPaise: number }>} items
 * @param {number[]} capturedQty
 * @param {number[]} tripsPaise
 * @param {{ refundsPaise?: number, heldPaise?: number, unknownTripCost?: boolean }} [options]
 */
export function computeBatchEconomics(items, capturedQty, tripsPaise, options = {}) {
  const refundsPaise = options.refundsPaise ?? 0;
  const heldPaise = options.heldPaise ?? 0;
  const unknownTripCost = Boolean(options.unknownTripCost);

  let grossPaise = 0;
  let settlementPaise = 0;
  let taxPaise = 0;
  let supportPaise = 0;
  let capturedCount = 0;

  for (let i = 0; i < items.length; i += 1) {
    const qty = capturedQty[i] ?? 0;
    const item = items[i];
    const customer = item.dropTotalPaise ?? item.customerPaise ?? 0;
    capturedCount += qty;
    grossPaise += customer * qty;
    settlementPaise += item.settlementPaise * qty;
    taxPaise += item.taxPaise * qty;
    supportPaise += item.supportPaise * qty;
  }

  const tripCostPaise = tripsPaise.reduce((sum, cost) => sum + cost, 0);
  const netReceiptsPaise = grossPaise - refundsPaise;
  const contributionBeforeTripPaise =
    netReceiptsPaise - settlementPaise - taxPaise - supportPaise;
  const contributionPaise = unknownTripCost
    ? null
    : contributionBeforeTripPaise - tripCostPaise;

  const marginPercent =
    !unknownTripCost && grossPaise > 0 && contributionPaise !== null
      ? Number(((contributionPaise / grossPaise) * 100).toFixed(2))
      : null;

  return {
    capturedCount,
    heldPaise,
    grossPaise,
    refundsPaise,
    netReceiptsPaise,
    settlementPaise,
    taxPaise,
    supportPaise,
    tripCostPaise,
    contributionBeforeTripPaise,
    contributionPaise,
    marginPercent,
    provisional: unknownTripCost,
    dataStatus: unknownTripCost ? "PROVISIONAL_MISSING_TRIP_COST" : "SIMULATED_COMPLETE",
  };
}

/**
 * Compute worst-allowed-mix contribution for a proposal at minimum quantity.
 * Picks the lowest unit-margin item across all meals for the entire batch.
 *
 * @param {Array<{ name?: string, mealId: string, dropTotalPaise?: number, customerPaise?: number, settlementPaise: number, taxPaise: number, supportPaise: number }>} items
 * @param {number} minimum
 * @param {number} estimatedTripCostPaise
 */
export function computeWorstAllowedMix(items, minimum, estimatedTripCostPaise) {
  if (!items.length || minimum <= 0) {
    return {
      insufficientData: true,
      lowestItemId: null,
      lowestItemName: null,
      unitMarginPaise: 0,
      grossPaise: 0,
      tripCostPaise: estimatedTripCostPaise,
      contributionPaise: 0,
      viable: false,
    };
  }

  let worstItem = items[0];
  let worstUnitMargin = computeUnitMarginBeforeTripPaise(worstItem);

  for (let i = 1; i < items.length; i += 1) {
    const candidate = items[i];
    const margin = computeUnitMarginBeforeTripPaise(candidate);
    if (margin < worstUnitMargin) {
      worstItem = candidate;
      worstUnitMargin = margin;
    }
  }

  const grossPaise = (worstItem.dropTotalPaise ?? worstItem.customerPaise ?? 0) * minimum;
  const contributionPaise = worstUnitMargin * minimum - estimatedTripCostPaise;

  return {
    insufficientData: false,
    lowestItemId: worstItem.mealId,
    lowestItemName: worstItem.name ?? worstItem.mealId,
    unitMarginPaise: worstUnitMargin,
    grossPaise,
    tripCostPaise: estimatedTripCostPaise,
    contributionPaise,
    viable: contributionPaise >= 0,
  };
}

/**
 * Compute conversion rate with strict zero-denominator guard.
 * @param {number} numerator
 * @param {number} denominator
 */
export function computeConversionRate(numerator, denominator) {
  if (!Number.isFinite(denominator) || denominator <= 0) {
    return {
      status: "INSUFFICIENT_DATA",
      numerator,
      denominator,
      percent: null,
    };
  }
  return {
    status: "OK",
    numerator,
    denominator,
    percent: Number(((numerator / denominator) * 100).toFixed(1)),
  };
}

/**
 * Deduplicate scoped activity or analytics events by unique event id,
 * preserving newest-first chronological ordering.
 * @template {{ id: string, createdAt: string }} T
 * @param {T[]} events
 * @returns {T[]}
 */
export function deduplicateEvents(events) {
  const seen = new Set();
  const unique = [];
  for (const event of events) {
    if (!event?.id || seen.has(event.id)) continue;
    seen.add(event.id);
    unique.push(event);
  }
  return unique.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * Verify whether fixture preview mode is allowed in the current runtime.
 * Production builds MUST fail closed when M2 auth is missing.
 * @param {{ nodeEnv?: string, fixtureFlag?: string }} env
 */
export function canServeFixtureMode(env) {
  const nodeEnv = env.nodeEnv ?? "production";
  if (nodeEnv === "production") {
    return false;
  }
  return env.fixtureFlag === "true" || nodeEnv === "development" || nodeEnv === "test";
}
