export function formatInr(paise: number): string;

export function formatIstTime(iso: string): string;

export function computeUnitMarginBeforeTripPaise(item: {
  dropTotalPaise?: number;
  customerPaise?: number;
  settlementPaise: number;
  taxPaise: number;
  supportPaise: number;
}): number;

export interface BatchEconomicsResult {
  capturedCount: number;
  heldPaise: number;
  grossPaise: number;
  refundsPaise: number;
  netReceiptsPaise: number;
  settlementPaise: number;
  taxPaise: number;
  supportPaise: number;
  tripCostPaise: number;
  contributionBeforeTripPaise: number;
  contributionPaise: number | null;
  marginPercent: number | null;
  provisional: boolean;
  dataStatus: "PROVISIONAL_MISSING_TRIP_COST" | "SIMULATED_COMPLETE";
}

export function computeBatchEconomics(
  items: Array<{
    dropTotalPaise?: number;
    customerPaise?: number;
    settlementPaise: number;
    taxPaise: number;
    supportPaise: number;
  }>,
  capturedQty: number[],
  tripsPaise: number[],
  options?: { refundsPaise?: number; heldPaise?: number; unknownTripCost?: boolean },
): BatchEconomicsResult;

export interface WorstAllowedMixResult {
  insufficientData: boolean;
  lowestItemId: string | null;
  lowestItemName: string | null;
  unitMarginPaise: number;
  grossPaise: number;
  tripCostPaise: number;
  contributionPaise: number;
  viable: boolean;
}

export function computeWorstAllowedMix(
  items: Array<{
    name?: string;
    mealId: string;
    dropTotalPaise?: number;
    customerPaise?: number;
    settlementPaise: number;
    taxPaise: number;
    supportPaise: number;
  }>,
  minimum: number,
  estimatedTripCostPaise: number,
): WorstAllowedMixResult;

export interface ConversionRateResult {
  status: "INSUFFICIENT_DATA" | "OK";
  numerator: number;
  denominator: number;
  percent: number | null;
}

export function computeConversionRate(
  numerator: number,
  denominator: number,
): ConversionRateResult;

export function deduplicateEvents<T extends { id: string; createdAt: string }>(
  events: T[],
): T[];

export function canServeFixtureMode(env: {
  nodeEnv?: string;
  fixtureFlag?: string;
}): boolean;
