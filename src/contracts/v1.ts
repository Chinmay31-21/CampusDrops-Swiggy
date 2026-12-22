/** Canonical JSON wire contract for the Campus Drops local prototype. */

export type Id = string;
export type Instant = string;
export type Paise = number;

export type Role = "STUDENT" | "RESTAURANT" | "ADMIN";

export const API_V1 = "/api/v1" as const;
export const CORE_API_V1 = `${API_V1}/core` as const;
export const DEMO_SESSION_API_V1 = `${CORE_API_V1}/demo/session` as const;
export const DEMO_SESSION_COOKIE_NAME = "campus_drops_demo_session" as const;
export const CORE_ROUTE_PATHS = {
  demoSession: DEMO_SESSION_API_V1,
  logout: DEMO_SESSION_API_V1,
  me: `${CORE_API_V1}/me`,
  budget: `${CORE_API_V1}/me/budget`,
  menu: `${CORE_API_V1}/menu`,
  drops: `${CORE_API_V1}/drops`,
  drop: (id: Id) => `${CORE_API_V1}/drops/${encodeURIComponent(id)}`,
  quote: `${CORE_API_V1}/quotes`,
  join: (id: Id) => `${CORE_API_V1}/drops/${encodeURIComponent(id)}/join`,
  orders: `${CORE_API_V1}/orders`,
  order: (id: Id) => `${CORE_API_V1}/orders/${encodeURIComponent(id)}`,
  cancelOrder: (id: Id) => `${CORE_API_V1}/orders/${encodeURIComponent(id)}/cancel`,
  pickupCredential: (id: Id) => `${CORE_API_V1}/orders/${encodeURIComponent(id)}/pickup-credential`,
  kitchen: `${CORE_API_V1}/kitchen`,
  transitionDrop: (id: Id) => `${CORE_API_V1}/drops/${encodeURIComponent(id)}/transition`,
  dispatchTrip: (id: Id) => `${CORE_API_V1}/trips/${encodeURIComponent(id)}/dispatch`,
  arriveTrip: (id: Id) => `${CORE_API_V1}/trips/${encodeURIComponent(id)}/arrive`,
  closeUnclaimed: (id: Id) => `${CORE_API_V1}/drops/${encodeURIComponent(id)}/close-unclaimed`,
  redeemPickup: `${CORE_API_V1}/pickups/redeem`,
  advanceDemoClock: `${CORE_API_V1}/demo/advance`,
} as const;

export type ApiSuccess<T> = {
  requestId: Id;
  serverTime: Instant;
  data: T;
};

export type ApiList<T> = ApiSuccess<T[]> & { nextCursor?: string };

export type ErrorCode =
  | "AUTH_REQUIRED"
  | "ACCESS_DENIED"
  | "NOT_FOUND"
  | "INVALID_REQUEST"
  | "INVALID_TERMS"
  | "ABOVE_BUDGET"
  | "QUOTE_EXPIRED"
  | "ALREADY_JOINED"
  | "FULL"
  | "CLOSED"
  | "STALE_VERSION"
  | "KEY_REUSED"
  | "PAYMENT_FAILED"
  | "INVALID_TRANSITION"
  | "TRIP_CAPACITY"
  | "NOT_READY"
  | "INVALID_CREDENTIAL"
  | "CREDENTIAL_EXPIRED"
  | "CREDENTIAL_USED"
  | "UNAVAILABLE";

export type ApiFailure = {
  requestId: Id;
  error: { code: ErrorCode; message: string; retryable: boolean };
};

export type ApiReply<T> = ApiSuccess<T> | ApiFailure;

export type DropState =
  | "OPEN"
  | "CONFIRMED"
  | "LOCKED"
  | "PREPARING"
  | "READY"
  | "HANDED_OVER"
  | "COMPLETE"
  | "EXPIRED"
  | "CANCELLED"
  | "CLOSED_WITH_UNCLAIMED";

export type DietaryType = "VEG" | "NON_VEG" | "VEGAN" | "EGG" | "UNKNOWN";

/** Public item fields are safe for student discovery. Settlement fields are omitted. */
export interface DropItem {
  id: Id;
  dropId: Id;
  mealId: Id;
  name: string;
  portion: string;
  dietary: DietaryType;
  image: string;
  regularTotalPaise: Paise | null;
  dropTotalPaise: Paise;
}

/** Public drop read model; never contains student or settlement data. */
export interface Drop {
  id: Id;
  branchId: Id;
  restaurant: string;
  campusId: Id;
  pointId: Id;
  gate: string;
  cutoffAt: Instant;
  pickupStartAt: Instant;
  pickupEndAt: Instant;
  revisedEta: Instant | null;
  minimum: number;
  capacity: number;
  activeCount: number;
  finalCount: number | null;
  status: DropState;
  version: number;
  termsVersion: string;
  items: DropItem[];
}

export interface StudentSession {
  userId: Id;
  role: "STUDENT";
  campusId: Id;
  verified: boolean;
  budgetPaise: Paise | null;
  preferenceVersion: number;
}

export interface RestaurantSession {
  userId: Id;
  role: "RESTAURANT";
  campusId: Id;
  branchId: Id;
}

export interface AdminSession {
  userId: Id;
  role: "ADMIN";
  campusIds: Id[];
}

export type Session = StudentSession | RestaurantSession | AdminSession;

export type BudgetUpdate = { budgetPaise: Paise; expectedVersion: number };

export interface MenuMeal {
  mealId: Id;
  branchId: Id;
  restaurant: string;
  name: string;
  description: string;
  portion: string;
  dietary: DietaryType;
  image: string;
  regularTotalPaise: Paise;
  currency: "INR";
}

export type QuoteRequest =
  | { kind: "REGULAR"; mealId: Id }
  | { kind: "DROP"; dropId: Id; itemId: Id; regularQuoteId?: Id };

export interface Quote {
  quoteId: Id;
  kind: "REGULAR" | "DROP";
  mealId: Id;
  itemId: Id | null;
  totalPaise: Paise;
  expiresAt: Instant;
  termsVersion: string;
  comparable: boolean;
  savingPaise: Paise | null;
  rescueOfferId: Id | null;
}

export interface JoinRequest {
  quoteId: Id;
  itemId: Id;
  acceptedTermsVersion: string;
  rescueOfferId?: Id;
}

export interface CancelOrderRequest {
  expectedVersion: number;
  reason: string;
}

export interface AdvanceDemoClockRequest {
  targetAt: Instant;
  expectedVersion: number;
}

/** Kitchen writes only LOCKED -> PREPARING -> READY. */
export type RestaurantDropAction = "START_PREPARING" | "MARK_READY";

export interface RestaurantDropTransitionRequest {
  action: RestaurantDropAction;
  expectedVersion: number;
}

export interface RestaurantDropTransitionResult {
  drop: Drop;
  updatedOrderCount: number;
}

/** Existing trip and order states carry dispatch, arrival and collection. */
export interface DeliveryTrip {
  id: Id;
  dropId: Id;
  tripNumber: number;
  capacity: number;
  assignedCount: number;
  status: "PLANNED" | "LOADED" | "DEPARTED" | "ARRIVED" | "CLOSED";
  estimatedCostPaise: Paise | null;
  actualCostPaise: Paise | null;
  departedAt: Instant | null;
  arrivedAt: Instant | null;
}

export interface TripMutationRequest {
  expectedDropVersion: number;
}

export interface ArriveTripRequest extends TripMutationRequest {
  /** Actual simulated trip cost in paise, or null when not yet recorded/unknown. */
  actualCostPaise: Paise | null;
}

export interface TripMutationResult {
  drop: Drop;
  trip: DeliveryTrip;
  updatedOrderCount: number;
  pickupEligibleCount: number;
}

export interface PickupCredential {
  orderId: Id;
  tripId: Id;
  credential: string;
  expiresAt: Instant;
}

export interface RedeemPickupRequest {
  credential: string;
}

export interface PickupRedemption {
  order: Order;
  drop: Drop;
  tripId: Id;
  redeemedAt: Instant;
}

export interface CloseUnclaimedRequest {
  expectedVersion: number;
}

export interface CloseUnclaimedResult {
  drop: Drop;
  unclaimedOrderIds: Id[];
}

export type PaymentState =
  | "INITIATED"
  | "AUTHORISED"
  | "CAPTURED"
  | "RELEASED"
  | "FAILED"
  | "REFUND_PENDING"
  | "REFUNDED";

export type OrderState =
  | "PENDING"
  | "RESERVED"
  | "CONFIRMED"
  | "PREPARING"
  | "IN_TRANSIT"
  | "READY"
  | "COLLECTED"
  | "CANCELLED"
  | "EXPIRED"
  | "UNCLAIMED";

export interface Order {
  id: Id;
  dropId: Id;
  itemId: Id;
  quoteId: Id;
  amountPaise: Paise;
  orderStatus: OrderState;
  paymentStatus: PaymentState;
  version: number;
  pickupEligible: boolean;
  reservedAt: Instant;
  confirmedAt: Instant | null;
}

export interface Joined {
  order: Order;
  drop: Drop;
}

/** Kitchen-facing aggregate. Never includes customer names, accounts or contacts. */
export interface KitchenRecord {
  drop: Drop;
  quantities: { itemId: Id; count: number; settlementPaise: Paise }[];
  confirmedCount: number;
  preparingCount: number;
  readyCount: number;
  inTransitCount: number;
  pickupEligibleCount: number;
  estimatedSettlementPaise: Paise;
  collectedCount: number;
  trips: DeliveryTrip[];
}

export interface StaffDrop extends Drop {
  trips: DeliveryTrip[];
}

export interface FinancialFacts {
  dropId: Id;
  version: number;
  source: "SIMULATED";
  activeCount: number;
  finalCount: number | null;
  capturedCount: number;
  collectedCount: number;
  heldPaise: Paise;
  releasedPaise: Paise;
  grossPaise: Paise;
  refundPaise: Paise;
  settlementPaise: Paise | null;
  taxPaise: Paise | null;
  supportPaise: Paise | null;
  trips: { tripId: Id; estimatedPaise: Paise | null; actualPaise: Paise | null }[];
  completeCosts: boolean;
  /** True when required costs are incomplete or captured orders lack recorded cost fields. */
  provisional: boolean;
  /** Reconciled contribution when completeCosts is true and all components are known; otherwise null. */
  contributionPaise: Paise | null;
}

export interface CoreActivityPage {
  events: { eventId: Id; dropId: Id; type: string; occurredAt: Instant }[];
  nextCursor?: string;
}

/** Local launcher may name only seeded principals; the server derives role and scope. */
export const DEMO_ACTOR_ALIASES = [
  "STUDENT_01",
  "STUDENT_02",
  "STUDENT_03",
  "STUDENT_04",
  "STUDENT_05",
  "STUDENT_06",
  "STUDENT_07",
  "STUDENT_08",
  "STUDENT_09",
  "STUDENT_10",
  "RESTAURANT_01",
  "ADMIN_01",
] as const;

export type DemoActorAlias = (typeof DEMO_ACTOR_ALIASES)[number];

export interface CreateDemoSessionRequest {
  actorAlias: DemoActorAlias;
}

export interface CreatedDemoSession {
  session: Session;
  expiresAt: Instant;
}

/** Exact payload: POST /api/v1/core/quotes, Idempotency-Key: <opaque key>. */
export type QuotePostBody = QuoteRequest;

/** Exact payload: POST /api/v1/core/drops/:id/join, Idempotency-Key: <opaque key>. */
export type JoinPostBody = JoinRequest;

/** Existing DropPreview stays unchanged; M1 adapts one selected DropItem into it. */
export interface DropPreviewAdapterInput {
  drop: Drop;
  item: DropItem;
}
