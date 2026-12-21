import "server-only";
import {
  DEMO_ACTOR_ALIASES,
  type AdvanceDemoClockRequest,
  type CancelOrderRequest,
  type CreateDemoSessionRequest,
  type DemoActorAlias,
  type Drop,
  type CloseUnclaimedRequest,
  type CloseUnclaimedResult,
  type FinancialFacts,
  type Id,
  type Instant,
  type JoinRequest,
  type Joined,
  type KitchenRecord,
  type MenuMeal,
  type Order,
  type PickupCredential,
  type PickupRedemption,
  type Paise,
  type Quote,
  type QuoteRequest,
  type RedeemPickupRequest,
  type RestaurantDropTransitionRequest,
  type RestaurantDropTransitionResult,
  type Role,
  type Session,
  type StaffDrop,
  type TripMutationRequest,
  type TripMutationResult,
  type ArriveTripRequest,
} from "@/contracts/v1";
import { coreTransactionBrand } from "./transaction-brand";
export { coreTransactionBrand } from "./transaction-brand";

/** Server-resolved identity. Never construct this from request JSON or route params. */
export interface AuthorizedSession {
  sessionId: Id;
  userId: Id;
  role: Role;
  campusIds: readonly Id[];
  branchId?: Id;
  verifiedStudent: boolean;
  budgetPaise?: Paise | null;
  preferenceVersion?: number;
  expiresAt: Instant;
}

export interface IssuedDemoSession {
  session: Session;
  expiresAt: Instant;
  /** Opaque random bearer value; handler may set it as an HttpOnly cookie only. */
  cookieValue: string;
}

/** Server session interface for the local launcher. Role and scope come from the seed. */
export interface SessionAuthority {
  requireSession(request: Request): Promise<AuthorizedSession>;
  createDemoSession(input: CreateDemoSessionRequest): Promise<IssuedDemoSession>;
  revokeSession(session: AuthorizedSession): Promise<void>;
  publicSession(session: AuthorizedSession): Session;
  requireRole(session: AuthorizedSession, role: Role): void;
  requireCampus(session: AuthorizedSession, campusId: Id): void;
  requireBranch(session: AuthorizedSession, branchId: Id): void;
}

/** Adapter-specific handle; M2 and M3 receive it only inside DatabasePort callbacks. */
export interface CoreTransaction {
  readonly [coreTransactionBrand]: true;
  get<T extends Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | undefined;
  all<T extends Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[];
  run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  exec(sql: string): void;
}

export type SqlValue = string | number | bigint | Uint8Array | null;

/** One transaction runner is shared by core and ops; callbacks must not outlive the transaction. */
export interface DatabasePort<Tx extends CoreTransaction> {
  read<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}

export interface BudgetResult {
  budgetPaise: Paise;
  preferenceVersion: number;
}

export interface DemoClockResult {
  serviceTime: Instant;
  version: number;
  closedDropIds: Id[];
}

export interface PublishedItemTerms {
  mealId: Id;
  portion: string;
  customerPaise: Paise;
  settlementPaise: Paise;
}

export interface PublishedTerms {
  branchId: Id;
  campusId: Id;
  pointId: Id;
  minimum: number;
  capacity: number;
  cutoffAt: Instant;
  pickupStartAt: Instant;
  pickupEndAt: Instant;
  items: PublishedItemTerms[];
}

export interface PublishApprovedDropPort<Tx extends CoreTransaction> {
  /** Call inside M3's approval transaction. Replaying a proposal revision returns its drop. */
  publishApprovedDrop(
    tx: Tx,
    proposalId: Id,
    revision: number,
    terms: PublishedTerms,
  ): Promise<{ dropId: Id }>;
}

export interface ReplayPort<Tx extends CoreTransaction> {
  withReplay<T>(
    tx: Tx,
    actor: AuthorizedSession,
    operation: string,
    key: string,
    fingerprint: string,
    execute: () => Promise<T>,
  ): Promise<T>;
}

/** Service boundary shared by route handlers and server-rendered M2/M3 pages. */
export interface CorePort<Tx extends CoreTransaction> extends PublishApprovedDropPort<Tx> {
  readonly database: DatabasePort<Tx>;
  readonly sessions: SessionAuthority;
  readMe(actor: AuthorizedSession): Promise<Session>;
  updateBudget(actor: AuthorizedSession, budgetPaise: Paise, expectedVersion: number): Promise<BudgetResult>;
  listDrops(actor: AuthorizedSession): Promise<Drop[]>;
  getDrop(actor: AuthorizedSession, dropId: Id): Promise<Drop>;
  listRegularMenu(actor: AuthorizedSession): Promise<MenuMeal[]>;
  createQuote(actor: AuthorizedSession, request: QuoteRequest, requestKey: string): Promise<Quote>;
  joinDrop(actor: AuthorizedSession, dropId: Id, request: JoinRequest, requestKey: string): Promise<Joined>;
  listOrders(actor: AuthorizedSession): Promise<Order[]>;
  getOrder(actor: AuthorizedSession, orderId: Id): Promise<Order>;
  cancelOrder(actor: AuthorizedSession, orderId: Id, request: CancelOrderRequest, requestKey: string): Promise<Order>;
  advanceDemoClock(actor: AuthorizedSession, request: AdvanceDemoClockRequest): Promise<DemoClockResult>;
  listKitchen(actor: AuthorizedSession): Promise<KitchenRecord[]>;
  getStaffDrop(actor: AuthorizedSession, dropId: Id): Promise<StaffDrop>;
  transitionRestaurantDrop(actor: AuthorizedSession, dropId: Id, request: RestaurantDropTransitionRequest, requestKey: string): Promise<RestaurantDropTransitionResult>;
  dispatchTrip(actor: AuthorizedSession, tripId: Id, request: TripMutationRequest, requestKey: string): Promise<TripMutationResult>;
  arriveTrip(actor: AuthorizedSession, tripId: Id, request: ArriveTripRequest, requestKey: string): Promise<TripMutationResult>;
  issuePickupCredential(actor: AuthorizedSession, orderId: Id, requestKey: string): Promise<PickupCredential>;
  redeemPickup(actor: AuthorizedSession, request: RedeemPickupRequest, requestKey: string): Promise<PickupRedemption>;
  closeUnclaimed(actor: AuthorizedSession, dropId: Id, request: CloseUnclaimedRequest, requestKey: string): Promise<CloseUnclaimedResult>;
  readFinancialFacts(tx: Tx, actor: AuthorizedSession, dropId: Id): Promise<FinancialFacts>;
  readActivity(
    tx: Tx,
    actor: AuthorizedSession,
    campusId: Id,
    after?: string,
  ): Promise<{ events: { eventId: Id; dropId: Id; type: string; occurredAt: Instant }[]; nextCursor?: string }>;
}

/** Shared replay keys include a canonical request fingerprint, never the cookie value. */
export function assertDemoActorAlias(value: string): asserts value is DemoActorAlias {
  if (!DEMO_ACTOR_ALIASES.includes(value as DemoActorAlias)) throw new TypeError("Unknown demo actor alias");
}
