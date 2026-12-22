/**
 * Member 03 (Admin & Operations) — Types aligned with canonical src/contracts/v1.ts.
 *
 * All monetary amounts are integer paise. All timestamps are ISO 8601 strings
 * with explicit timezone offsets (displayed in Asia/Kolkata).
 */

import type {
  DropState,
  FinancialFacts,
  Id,
  Instant,
  Paise,
  Role,
  StaffDrop,
} from "@/contracts/v1";

export type DataSource = "SIMULATED" | "LIVE";

export type UserRole = Role;

export type DropStatus = DropState;

export type ProposalStatus =
  | "SUBMITTED"
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "DECLINED";

export type ProposalDecision = "APPROVED" | "CHANGES_REQUESTED" | "DECLINED";

export type TicketStatus = "OPEN" | "ACKNOWLEDGED" | "RESOLVED";

export type TicketType =
  | "HOLD_QUERY"
  | "DELAY"
  | "PICKUP_ISSUE"
  | "QUALITY"
  | "CANCELLATION"
  | "SUPPORT"
  | "OTHER";

export type OpsScenarioId =
  | "waiting"
  | "locked"
  | "two-trips"
  | "mixed"
  | "expired";

export type OpsViewState =
  | "ready"
  | "loading"
  | "empty"
  | "stale"
  | "unavailable"
  | "denied";

export interface OpsSession {
  userId: string;
  role: UserRole;
  campusId: string;
  branchId?: string | null;
  verified: boolean;
}

export interface ApiEnvelope<T> {
  data: T;
  requestId: string;
  serverTime: string;
  nextCursor?: string | null;
}

export interface ApiErrorEnvelope {
  error: {
    code:
      | "UNAUTHENTICATED"
      | "FORBIDDEN"
      | "NOT_FOUND"
      | "CONFLICT"
      | "VALIDATION_ERROR"
      | "INTEGRATION_PENDING";
    message: string;
    retryable: boolean;
  };
  requestId: string;
}

export interface OpsDrop {
  id: string;
  branchId: string;
  restaurant: string;
  campusId: string;
  gate: string;
  minimum: number;
  capacity: number;
  cutoffAt: string;
  pickupStartAt: string;
  pickupEndAt: string;
  revisedPickupStartAt?: string | null;
  revisedPickupEndAt?: string | null;
  state: DropStatus;
  version: number;
}

export interface OpsMealItem {
  mealId: string;
  name: string;
  portion: string;
  dropTotalPaise: number;
  settlementPaise: number;
  taxPaise: number;
  supportPaise: number;
}

export interface OpsScenarioCase {
  id: OpsScenarioId;
  label: string;
  state: DropStatus;
  active: number;
  heldPaise: number;
  releasedPaise: number;
  collectedCount: number;
  capturedQty: number[];
  tripsPaise: number[];
  grossPaise: number;
  contributionPaise: number;
  refundsPaise: number;
  unknownTripCost: boolean;
  statusNote: string;
}

export interface OpsProposalItem {
  mealId: Id;
  name: string;
  portion: string;
  customerPaise: Paise;
  settlementPaise: Paise;
  taxPaise: Paise;
  supportPaise: Paise;
}

export interface OpsDecisionRecord {
  id: Id;
  revision: number;
  decision: ProposalDecision;
  reason: string;
  actorId: Id;
  createdAt: Instant;
}

export interface OpsProposal {
  proposalId: Id;
  branchId: Id;
  restaurant: string;
  campusId: Id;
  pointId: Id;
  pointLabel: string;
  minimum: number;
  capacity: number;
  estimatedTripCount: number;
  estimatedTripCostPaise: Paise | null;
  cutoffAt: Instant;
  pickupStartAt: Instant;
  pickupEndAt: Instant;
  status: ProposalStatus;
  revision: number;
  version: number;
  publishedDropId: Id | null;
  items: OpsProposalItem[];
  decisions: OpsDecisionRecord[];
  createdAt: Instant;
  updatedAt: Instant;
}

export interface OpsTicketMessage {
  id: Id;
  authorId: Id;
  authorRole: Role;
  body: string;
  createdAt: Instant;
}

export interface OpsTicket {
  ticketId: Id;
  campusId: Id;
  creatorId: Id;
  creatorRole: "STUDENT" | "RESTAURANT";
  orderId: Id | null;
  dropId: Id | null;
  type: TicketType;
  subject: string;
  status: TicketStatus;
  version: number;
  createdAt: Instant;
  updatedAt: Instant;
  resolvedAt: Instant | null;
  messages: OpsTicketMessage[];
}

export interface OpsActivityEvent {
  id: Id;
  campusId: Id;
  entityType: "DROP" | "PROPOSAL" | "TICKET" | "PAYMENT" | "PICKUP";
  entityId: Id;
  action: string;
  actorLabel: string;
  summary: string;
  createdAt: Instant;
  source: DataSource;
}

/** Input payloads for /api/v1/ops/* routes */
export interface CreateProposalInput {
  campusId: Id;
  pointId: Id;
  minimum: number;
  capacity: number;
  estimatedTripCostPaise?: Paise | null;
  cutoffAt: Instant;
  pickupStartAt: Instant;
  pickupEndAt: Instant;
  items: Array<{
    mealId: Id;
    portion: string;
    customerPaise: Paise;
    settlementPaise: Paise;
  }>;
}

export interface ResubmitProposalInput {
  expectedVersion: number;
  minimum: number;
  capacity: number;
  estimatedTripCostPaise?: Paise | null;
  cutoffAt: Instant;
  pickupStartAt: Instant;
  pickupEndAt: Instant;
  items: Array<{
    mealId: Id;
    portion: string;
    customerPaise: Paise;
    settlementPaise: Paise;
  }>;
}

export interface ProposalDecisionInput {
  expectedVersion: number;
  decision: ProposalDecision;
  reason?: string;
}

export interface CreateTicketInput {
  orderId?: Id;
  dropId?: Id;
  type: TicketType;
  subject?: string;
  message: string;
}

export interface TicketMessageInput {
  message: string;
  expectedVersion: number;
}

export interface UpdateTicketInput {
  status: "ACKNOWLEDGED" | "RESOLVED";
  expectedVersion: number;
  resolution?: string;
}

/** Live dashboard payload returned by GET /api/v1/ops/dashboard and SSR /admin */
export interface OpsLiveSummary {
  campusId: Id;
  campusName: string;
  source: "SIMULATED";
  dataCompleteness: "COMPLETE" | "PROVISIONAL_MISSING_COSTS";
  activeDropCount: number;
  totalActiveCommitments: number;
  totalFinalCount: number;
  totalCapturedCount: number;
  totalCollectedCount: number;
  totalHeldPaise: Paise;
  totalReleasedPaise: Paise;
  totalGrossPaise: Paise;
  totalRefundPaise: Paise;
  totalSettlementPaise: Paise | null;
  totalTaxPaise: Paise | null;
  totalSupportPaise: Paise | null;
  totalTripEstimatedPaise: Paise | null;
  totalTripActualPaise: Paise | null;
  estimatedContributionPaise: Paise | null;
  drops: FinancialFacts[];
}

export interface OpsLiveDashboard {
  mode: "CORE_CONNECTED";
  source: "SIMULATED";
  actor: { userId: Id; role: Role; campusIds: Id[] };
  campusId: Id;
  campusName: string;
  serviceClock: Instant;
  serviceClockVersion: number;
  serverTime: Instant;
  drops: StaffDrop[];
  summary: OpsLiveSummary;
  proposals: OpsProposal[];
  tickets: OpsTicket[];
  activity: OpsActivityEvent[];
  unavailableActions: string[];
}

/** Fixture-only snapshot retained for M3.1 tests and offline design previews */
export interface OpsDashboardSnapshot {
  source: DataSource;
  fixtureMode: boolean;
  serviceClock: string;
  campusName: string;
  serviceDayLabel: string;
  lastRefreshedAt: string;
  drop: OpsDrop;
  items: OpsMealItem[];
  scenarios: OpsScenarioCase[];
  proposals: OpsProposal[];
  tickets: OpsTicket[];
  activity: OpsActivityEvent[];
  integrationStatus: {
    authHelper: "PENDING_M2" | "CONNECTED";
    coreDb: "PENDING_M2" | "CONNECTED";
    publishApprovedDrop: "PENDING_M2" | "CONNECTED";
    coreTransitions: "PENDING_M2" | "CONNECTED";
    pickupRedeem: "PENDING_M2" | "CONNECTED";
  };
}
