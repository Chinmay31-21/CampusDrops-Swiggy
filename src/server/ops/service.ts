import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { FinancialFacts, Id, Role, StaffDrop } from "@/contracts/v1";
import { CoreError } from "@/server/core/errors";
import type { AuthorizedSession } from "@/server/core/ports";
import { getCoreService } from "@/server/core/service";
import type { SqliteTransaction } from "@/server/core/sqlite.mjs";
import { deduplicateEvents } from "./economics.mjs";
import type {
  CreateProposalInput,
  CreateTicketInput,
  OpsActivityEvent,
  OpsDecisionRecord,
  OpsLiveDashboard,
  OpsLiveSummary,
  OpsProposal,
  OpsProposalItem,
  OpsTicket,
  OpsTicketMessage,
  ProposalDecision,
  ProposalDecisionInput,
  ProposalStatus,
  ResubmitProposalInput,
  TicketMessageInput,
  TicketStatus,
  TicketType,
  UpdateTicketInput,
} from "./types";
import {
  validateProposalDecision,
  validateProposalTerms,
  validateTicketCreation,
  validateTicketStatusTransition,
} from "./validation.mjs";

type Row = Record<string, unknown>;

const DEFAULT_TAX_PAISE = 500;
const DEFAULT_SUPPORT_PAISE = 400;

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}

function isoFromMs(ms: unknown): string {
  return new Date(Number(ms)).toISOString();
}

function requireAdminCampus(actor: AuthorizedSession, campusId?: Id): Id {
  if (actor.role !== "ADMIN") {
    throw new CoreError("ACCESS_DENIED", "ADMIN role is required.");
  }
  const target = campusId ?? actor.campusIds[0];
  if (!target || !actor.campusIds.includes(target)) {
    throw new CoreError("ACCESS_DENIED", "Campus access denied.");
  }
  return target;
}

export class CampusDropsOps {
  private readonly core = getCoreService();

  // ---------------------------------------------------------------------------
  // Proposals
  // ---------------------------------------------------------------------------

  async listProposals(
    actor: AuthorizedSession,
    statusFilter?: string,
  ): Promise<OpsProposal[]> {
    return this.core.database.read(async (tx) => {
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (actor.role === "ADMIN") {
        if (actor.campusIds.length === 0) return [];
        clauses.push(`p.campus_id IN (${actor.campusIds.map(() => "?").join(",")})`);
        params.push(...actor.campusIds);
      } else if (actor.role === "RESTAURANT") {
        if (!actor.branchId) {
          throw new CoreError("ACCESS_DENIED", "Restaurant branch scope is required.");
        }
        clauses.push("p.branch_id = ?");
        params.push(actor.branchId);
      } else {
        throw new CoreError("ACCESS_DENIED", "Staff role is required to view proposals.");
      }

      if (statusFilter && statusFilter !== "ALL") {
        clauses.push("p.status = ?");
        params.push(statusFilter);
      }

      const rows = tx.all<Row>(
        `SELECT p.*, r.name AS restaurant_name, pp.label AS point_label
         FROM ops_proposals p
         JOIN restaurants r ON r.id = p.branch_id
         JOIN pickup_points pp ON pp.id = p.point_id
         WHERE ${clauses.join(" AND ")}
         ORDER BY p.cutoff_at_ms ASC, p.created_at_ms ASC`,
        ...params,
      );

      return rows.map((row) => this.hydrateProposal(tx, row));
    });
  }

  async getProposal(actor: AuthorizedSession, proposalId: Id): Promise<OpsProposal> {
    return this.core.database.read(async (tx) => {
      const row = tx.get<Row>(
        `SELECT p.*, r.name AS restaurant_name, pp.label AS point_label
         FROM ops_proposals p
         JOIN restaurants r ON r.id = p.branch_id
         JOIN pickup_points pp ON pp.id = p.point_id
         WHERE p.id = ?`,
        proposalId,
      );
      if (!row) throw new CoreError("NOT_FOUND", "Proposal not found.");
      this.assertProposalScope(actor, row);
      return this.hydrateProposal(tx, row);
    });
  }

  async createProposal(
    actor: AuthorizedSession,
    rawInput: CreateProposalInput | Record<string, unknown>,
    requestKey: string,
  ): Promise<OpsProposal> {
    if (actor.role !== "RESTAURANT" || !actor.branchId) {
      throw new CoreError("ACCESS_DENIED", "RESTAURANT role is required to submit proposals.");
    }

    const input = await this.normalizeCreateProposalInput(actor, rawInput);
    const validation = validateProposalTerms(input);
    if (!validation.ok) {
      throw new CoreError("INVALID_REQUEST", validation.message ?? "Invalid proposal terms.");
    }

    return this.core.database.transaction(async (tx) => {
      return this.core.withReplay(
        tx,
        actor,
        "ops:createProposal",
        requestKey,
        fingerprint(input),
        async () => {
          const campusId = input.campusId;
          if (!actor.campusIds.includes(campusId)) {
            throw new CoreError("ACCESS_DENIED", "Campus access denied.");
          }
          const partnership = tx.get<Row>(
            `SELECT rc.branch_id FROM restaurant_campuses rc
             JOIN pickup_points pp ON pp.id = ? AND pp.campus_id = rc.campus_id AND pp.is_active = 1
             WHERE rc.branch_id = ? AND rc.campus_id = ? AND rc.status = 'ACTIVE'`,
            input.pointId,
            actor.branchId!,
            campusId,
          );
          if (!partnership) {
            throw new CoreError(
              "INVALID_TERMS",
              "Branch, campus, or pickup point is not approved.",
            );
          }

          for (const item of input.items) {
            const meal = tx.get<Row>(
              "SELECT id FROM meals WHERE id = ? AND branch_id = ? AND is_active = 1",
              item.mealId,
              actor.branchId!,
            );
            if (!meal) {
              throw new CoreError(
                "INVALID_TERMS",
                `Meal ${item.mealId} is not active at your branch.`,
              );
            }
          }

          const now = Date.now();
          const proposalId = randomUUID();
          const estimatedTripCostPaise =
            typeof input.estimatedTripCostPaise === "number" &&
            Number.isSafeInteger(input.estimatedTripCostPaise) &&
            input.estimatedTripCostPaise >= 0
              ? input.estimatedTripCostPaise
              : null;

          tx.run(
            `INSERT INTO ops_proposals(
              id, branch_id, campus_id, point_id, submitted_by, minimum_orders, capacity,
              estimated_trip_cost_paise, cutoff_at_ms, pickup_start_at_ms, pickup_end_at_ms,
              status, revision, version, published_drop_id, created_at_ms, updated_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', 1, 1, NULL, ?, ?)`,
            proposalId,
            actor.branchId!,
            campusId,
            input.pointId,
            actor.userId,
            input.minimum,
            input.capacity,
            estimatedTripCostPaise,
            Date.parse(input.cutoffAt),
            Date.parse(input.pickupStartAt),
            Date.parse(input.pickupEndAt),
            now,
            now,
          );

          for (const item of input.items) {
            tx.run(
              `INSERT INTO ops_proposal_items(
                proposal_id, revision, meal_id, portion, customer_paise,
                settlement_paise, tax_paise, support_paise
              ) VALUES (?, 1, ?, ?, ?, ?, ?, ?)`,
              proposalId,
              item.mealId,
              item.portion.trim(),
              item.customerPaise,
              item.settlementPaise,
              DEFAULT_TAX_PAISE,
              DEFAULT_SUPPORT_PAISE,
            );
          }

          this.insertOpsEvent(
            tx,
            campusId,
            "PROPOSAL",
            proposalId,
            "PROPOSAL_SUBMITTED",
            actor.userId,
            `Submitted revision 1 (${input.minimum}/${input.capacity} meals).`,
            now,
          );

          const row = tx.get<Row>(
            `SELECT p.*, r.name AS restaurant_name, pp.label AS point_label
             FROM ops_proposals p
             JOIN restaurants r ON r.id = p.branch_id
             JOIN pickup_points pp ON pp.id = p.point_id
             WHERE p.id = ?`,
            proposalId,
          )!;
          return this.hydrateProposal(tx, row);
        },
      );
    });
  }

  async resubmitProposal(
    actor: AuthorizedSession,
    proposalId: Id,
    input: ResubmitProposalInput,
    requestKey: string,
  ): Promise<OpsProposal> {
    if (actor.role !== "RESTAURANT" || !actor.branchId) {
      throw new CoreError("ACCESS_DENIED", "RESTAURANT role is required to resubmit.");
    }
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new CoreError("INVALID_REQUEST", "expectedVersion must be a positive integer.");
    }
    const validation = validateProposalTerms(input);
    if (!validation.ok) {
      throw new CoreError("INVALID_REQUEST", validation.message ?? "Invalid proposal terms.");
    }

    return this.core.database.transaction(async (tx) => {
      return this.core.withReplay(
        tx,
        actor,
        `ops:resubmitProposal:${proposalId}`,
        requestKey,
        fingerprint(input),
        async () => {
          const existing = tx.get<Row>("SELECT * FROM ops_proposals WHERE id = ?", proposalId);
          if (!existing || String(existing.branch_id) !== actor.branchId) {
            throw new CoreError("NOT_FOUND", "Proposal not found.");
          }
          if (Number(existing.version) !== input.expectedVersion) {
            throw new CoreError("STALE_VERSION", "Proposal version changed. Refresh before resubmitting.");
          }
          if (String(existing.status) !== "CHANGES_REQUESTED") {
            throw new CoreError("CLOSED", "Only CHANGES_REQUESTED proposals can be resubmitted.");
          }

          for (const item of input.items) {
            const meal = tx.get<Row>(
              "SELECT id FROM meals WHERE id = ? AND branch_id = ? AND is_active = 1",
              item.mealId,
              actor.branchId!,
            );
            if (!meal) {
              throw new CoreError("INVALID_TERMS", `Meal ${item.mealId} is not active at your branch.`);
            }
          }

          const now = Date.now();
          const nextRevision = Number(existing.revision) + 1;
          const nextVersion = Number(existing.version) + 1;
          const estimatedTripCostPaise =
            typeof input.estimatedTripCostPaise === "number" &&
            Number.isSafeInteger(input.estimatedTripCostPaise) &&
            input.estimatedTripCostPaise >= 0
              ? input.estimatedTripCostPaise
              : existing.estimated_trip_cost_paise === null ||
                  existing.estimated_trip_cost_paise === undefined
                ? null
                : Number(existing.estimated_trip_cost_paise);

          tx.run(
            `UPDATE ops_proposals
             SET minimum_orders = ?, capacity = ?, estimated_trip_cost_paise = ?,
                 cutoff_at_ms = ?, pickup_start_at_ms = ?, pickup_end_at_ms = ?,
                 status = 'SUBMITTED', revision = ?, version = ?, updated_at_ms = ?
             WHERE id = ? AND version = ?`,
            input.minimum,
            input.capacity,
            estimatedTripCostPaise,
            Date.parse(input.cutoffAt),
            Date.parse(input.pickupStartAt),
            Date.parse(input.pickupEndAt),
            nextRevision,
            nextVersion,
            now,
            proposalId,
            input.expectedVersion,
          );

          for (const item of input.items) {
            tx.run(
              `INSERT INTO ops_proposal_items(
                proposal_id, revision, meal_id, portion, customer_paise,
                settlement_paise, tax_paise, support_paise
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              proposalId,
              nextRevision,
              item.mealId,
              item.portion.trim(),
              item.customerPaise,
              item.settlementPaise,
              DEFAULT_TAX_PAISE,
              DEFAULT_SUPPORT_PAISE,
            );
          }

          this.insertOpsEvent(
            tx,
            String(existing.campus_id),
            "PROPOSAL",
            proposalId,
            "PROPOSAL_RESUBMITTED",
            actor.userId,
            `Resubmitted revision ${nextRevision} after requested changes.`,
            now,
          );

          const row = tx.get<Row>(
            `SELECT p.*, r.name AS restaurant_name, pp.label AS point_label
             FROM ops_proposals p
             JOIN restaurants r ON r.id = p.branch_id
             JOIN pickup_points pp ON pp.id = p.point_id
             WHERE p.id = ?`,
            proposalId,
          )!;
          return this.hydrateProposal(tx, row);
        },
      );
    });
  }

  async decideProposal(
    actor: AuthorizedSession,
    proposalId: Id,
    input: ProposalDecisionInput,
    requestKey: string,
  ): Promise<OpsProposal> {
    if (actor.role !== "ADMIN") {
      throw new CoreError("ACCESS_DENIED", "ADMIN role is required to decide proposals.");
    }
    const validation = validateProposalDecision(input);
    if (!validation.ok) {
      throw new CoreError("INVALID_REQUEST", validation.message ?? "Invalid proposal decision.");
    }

    return this.core.database.transaction(async (tx) => {
      return this.core.withReplay(
        tx,
        actor,
        `ops:decideProposal:${proposalId}`,
        requestKey,
        fingerprint({ ...input, reason: validation.reason }),
        async () => {
          const existing = tx.get<Row>("SELECT * FROM ops_proposals WHERE id = ?", proposalId);
          if (!existing) throw new CoreError("NOT_FOUND", "Proposal not found.");
          if (!actor.campusIds.includes(String(existing.campus_id))) {
            throw new CoreError("ACCESS_DENIED", "Campus access denied.");
          }
          if (Number(existing.version) !== input.expectedVersion) {
            throw new CoreError(
              "STALE_VERSION",
              "Proposal version changed. Refresh before recording a decision.",
            );
          }
          if (String(existing.status) !== "SUBMITTED") {
            throw new CoreError("CLOSED", "Only SUBMITTED proposals can be reviewed.");
          }

          const revision = Number(existing.revision);
          const nextVersion = Number(existing.version) + 1;
          const now = Date.now();
          const items = tx.all<Row>(
            "SELECT * FROM ops_proposal_items WHERE proposal_id = ? AND revision = ? ORDER BY meal_id",
            proposalId,
            revision,
          );
          if (items.length === 0) {
            throw new CoreError("INVALID_TERMS", "Proposal revision has no meal items.");
          }

          let publishedDropId: string | null = null;
          if (input.decision === "APPROVED") {
            // Publish ONCE inside the exact same SQLite transaction!
            // If M2 rejects or throws, the entire approval rolls back cleanly.
            const published = await this.core.publishApprovedDrop(tx, proposalId, revision, {
              branchId: String(existing.branch_id),
              campusId: String(existing.campus_id),
              pointId: String(existing.point_id),
              minimum: Number(existing.minimum_orders),
              capacity: Number(existing.capacity),
              cutoffAt: isoFromMs(existing.cutoff_at_ms),
              pickupStartAt: isoFromMs(existing.pickup_start_at_ms),
              pickupEndAt: isoFromMs(existing.pickup_end_at_ms),
              items: items.map((item) => ({
                mealId: String(item.meal_id),
                portion: String(item.portion),
                customerPaise: Number(item.customer_paise),
                settlementPaise: Number(item.settlement_paise),
              })),
            });
            publishedDropId = published.dropId;
          }

          const snapshotJson = JSON.stringify({
            minimum: Number(existing.minimum_orders),
            capacity: Number(existing.capacity),
            estimatedTripCostPaise: existing.estimated_trip_cost_paise,
            cutoffAt: isoFromMs(existing.cutoff_at_ms),
            pickupStartAt: isoFromMs(existing.pickup_start_at_ms),
            pickupEndAt: isoFromMs(existing.pickup_end_at_ms),
            items: items.map((i) => ({
              mealId: String(i.meal_id),
              portion: String(i.portion),
              customerPaise: Number(i.customer_paise),
              settlementPaise: Number(i.settlement_paise),
              taxPaise: Number(i.tax_paise),
              supportPaise: Number(i.support_paise),
            })),
          });

          tx.run(
            `INSERT INTO ops_decisions(
              id, proposal_id, revision, actor_id, decision, reason, terms_snapshot_json, created_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            randomUUID(),
            proposalId,
            revision,
            actor.userId,
            input.decision,
            validation.reason,
            snapshotJson,
            now,
          );

          tx.run(
            `UPDATE ops_proposals
             SET status = ?, version = ?, published_drop_id = ?, updated_at_ms = ?
             WHERE id = ? AND version = ?`,
            input.decision,
            nextVersion,
            publishedDropId,
            now,
            proposalId,
            input.expectedVersion,
          );

          this.insertOpsEvent(
            tx,
            String(existing.campus_id),
            "PROPOSAL",
            proposalId,
            `PROPOSAL_${input.decision}`,
            actor.userId,
            publishedDropId
              ? `Approved rev ${revision} and published drop ${publishedDropId}.`
              : `${input.decision} rev ${revision}: ${validation.reason}`,
            now,
          );

          const row = tx.get<Row>(
            `SELECT p.*, r.name AS restaurant_name, pp.label AS point_label
             FROM ops_proposals p
             JOIN restaurants r ON r.id = p.branch_id
             JOIN pickup_points pp ON pp.id = p.point_id
             WHERE p.id = ?`,
            proposalId,
          )!;
          return this.hydrateProposal(tx, row);
        },
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Support Tickets & Private Messages
  // ---------------------------------------------------------------------------

  async listTickets(
    actor: AuthorizedSession,
    roleFilter?: "ALL" | "STUDENT" | "RESTAURANT",
  ): Promise<OpsTicket[]> {
    return this.core.database.read(async (tx) => {
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (actor.role === "ADMIN") {
        if (actor.campusIds.length === 0) return [];
        clauses.push(`t.campus_id IN (${actor.campusIds.map(() => "?").join(",")})`);
        params.push(...actor.campusIds);
        if (roleFilter === "STUDENT" || roleFilter === "RESTAURANT") {
          clauses.push("t.creator_role = ?");
          params.push(roleFilter);
        }
      } else {
        clauses.push("t.creator_id = ?");
        params.push(actor.userId);
      }

      const rows = tx.all<Row>(
        `SELECT t.* FROM ops_tickets t
         WHERE ${clauses.join(" AND ")}
         ORDER BY CASE t.status WHEN 'OPEN' THEN 0 WHEN 'ACKNOWLEDGED' THEN 1 ELSE 2 END,
                  t.created_at_ms ASC, t.id ASC`,
        ...params,
      );

      return rows.map((row) => this.hydrateTicket(tx, row));
    });
  }

  async getTicket(actor: AuthorizedSession, ticketId: Id): Promise<OpsTicket> {
    return this.core.database.read(async (tx) => {
      const row = tx.get<Row>("SELECT * FROM ops_tickets WHERE id = ?", ticketId);
      if (!row) throw new CoreError("NOT_FOUND", "Ticket not found.");
      this.assertTicketScope(actor, row);
      return this.hydrateTicket(tx, row);
    });
  }

  async createTicket(
    actor: AuthorizedSession,
    input: CreateTicketInput,
    requestKey: string,
  ): Promise<OpsTicket> {
    if (actor.role !== "STUDENT" && actor.role !== "RESTAURANT") {
      throw new CoreError(
        "ACCESS_DENIED",
        "Only students or restaurant staff can open support tickets.",
      );
    }
    const validation = validateTicketCreation(input);
    if (!validation.ok) {
      throw new CoreError("INVALID_REQUEST", validation.message);
    }

    return this.core.database.transaction(async (tx) => {
      return this.core.withReplay(
        tx,
        actor,
        "ops:createTicket",
        requestKey,
        fingerprint(input),
        async () => {
          let campusId: string;

          if (validation.orderId) {
            if (actor.role !== "STUDENT") {
              throw new CoreError("ACCESS_DENIED", "Only students can open order tickets.");
            }
            const order = tx.get<Row>(
              `SELECT o.id, d.campus_id
               FROM orders o JOIN drops d ON d.id = o.drop_id
               WHERE o.id = ? AND o.profile_id = ?`,
              validation.orderId,
              actor.userId,
            );
            if (!order) throw new CoreError("NOT_FOUND", "Order not found.");
            campusId = String(order.campus_id);
          } else {
            if (actor.role !== "RESTAURANT" || !actor.branchId) {
              throw new CoreError(
                "ACCESS_DENIED",
                "Only restaurant staff can open drop delay tickets.",
              );
            }
            const drop = tx.get<Row>(
              "SELECT id, campus_id FROM drops WHERE id = ? AND branch_id = ?",
              validation.dropId!,
              actor.branchId,
            );
            if (!drop) throw new CoreError("NOT_FOUND", "Drop not found.");
            campusId = String(drop.campus_id);
          }

          const now = Date.now();
          const ticketId = randomUUID();
          const msgId = randomUUID();

          tx.run(
            `INSERT INTO ops_tickets(
              id, campus_id, creator_id, creator_role, order_id, drop_id,
              type, subject, status, version, created_at_ms, updated_at_ms, resolved_at_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', 1, ?, ?, NULL)`,
            ticketId,
            campusId,
            actor.userId,
            actor.role,
            validation.orderId,
            validation.dropId,
            input.type,
            validation.subject,
            now,
            now,
          );

          tx.run(
            `INSERT INTO ops_messages(id, ticket_id, author_id, author_role, body, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?)`,
            msgId,
            ticketId,
            actor.userId,
            actor.role,
            validation.message,
            now,
          );

          this.insertOpsEvent(
            tx,
            campusId,
            "TICKET",
            ticketId,
            "TICKET_OPENED",
            actor.userId,
            `${actor.role} opened ${input.type} ticket (${validation.orderId ?? validation.dropId}).`,
            now,
          );

          const row = tx.get<Row>("SELECT * FROM ops_tickets WHERE id = ?", ticketId)!;
          return this.hydrateTicket(tx, row);
        },
      );
    });
  }

  async postTicketMessage(
    actor: AuthorizedSession,
    ticketId: Id,
    input: TicketMessageInput,
    requestKey: string,
  ): Promise<OpsTicket> {
    const body = typeof input.message === "string" ? input.message.trim() : "";
    if (!body || body.length > 1000) {
      throw new CoreError("INVALID_REQUEST", "message is required (1-1000 chars).");
    }
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new CoreError("INVALID_REQUEST", "expectedVersion must be a positive integer.");
    }

    return this.core.database.transaction(async (tx) => {
      return this.core.withReplay(
        tx,
        actor,
        `ops:postMessage:${ticketId}`,
        requestKey,
        fingerprint({ message: body, expectedVersion: input.expectedVersion }),
        async () => {
          const ticket = tx.get<Row>("SELECT * FROM ops_tickets WHERE id = ?", ticketId);
          if (!ticket) throw new CoreError("NOT_FOUND", "Ticket not found.");
          this.assertTicketScope(actor, ticket);

          if (Number(ticket.version) !== input.expectedVersion) {
            throw new CoreError("STALE_VERSION", "Ticket updated. Refresh before replying.");
          }

          const now = Date.now();
          tx.run(
            `INSERT INTO ops_messages(id, ticket_id, author_id, author_role, body, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?)`,
            randomUUID(),
            ticketId,
            actor.userId,
            actor.role,
            body,
            now,
          );

          tx.run(
            "UPDATE ops_tickets SET version = version + 1, updated_at_ms = ? WHERE id = ?",
            now,
            ticketId,
          );

          this.insertOpsEvent(
            tx,
            String(ticket.campus_id),
            "TICKET",
            ticketId,
            "TICKET_REPLIED",
            actor.userId,
            `${actor.role} posted a private message on ticket.`,
            now,
          );

          const updated = tx.get<Row>("SELECT * FROM ops_tickets WHERE id = ?", ticketId)!;
          return this.hydrateTicket(tx, updated);
        },
      );
    });
  }

  async updateTicketStatus(
    actor: AuthorizedSession,
    ticketId: Id,
    input: UpdateTicketInput,
    requestKey: string,
  ): Promise<OpsTicket> {
    if (actor.role !== "ADMIN") {
      throw new CoreError("ACCESS_DENIED", "ADMIN role is required to update ticket status.");
    }
    if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new CoreError("INVALID_REQUEST", "expectedVersion must be a positive integer.");
    }

    return this.core.database.transaction(async (tx) => {
      return this.core.withReplay(
        tx,
        actor,
        `ops:updateTicket:${ticketId}`,
        requestKey,
        fingerprint(input),
        async () => {
          const ticket = tx.get<Row>("SELECT * FROM ops_tickets WHERE id = ?", ticketId);
          if (!ticket) throw new CoreError("NOT_FOUND", "Ticket not found.");
          this.assertTicketScope(actor, ticket);

          if (Number(ticket.version) !== input.expectedVersion) {
            throw new CoreError("STALE_VERSION", "Ticket updated. Refresh before changing status.");
          }

          const check = validateTicketStatusTransition(
            String(ticket.status),
            input.status,
            input.resolution,
          );
          if (!check.ok) {
            throw new CoreError("INVALID_REQUEST", check.message ?? "Invalid ticket status transition.");
          }

          const now = Date.now();
          if (input.status === "RESOLVED") {
            tx.run(
              `INSERT INTO ops_messages(id, ticket_id, author_id, author_role, body, created_at_ms)
               VALUES (?, ?, ?, 'ADMIN', ?, ?)`,
              randomUUID(),
              ticketId,
              actor.userId,
              check.resolution ?? "",
              now,
            );
            tx.run(
              `UPDATE ops_tickets
               SET status = 'RESOLVED', version = version + 1, updated_at_ms = ?, resolved_at_ms = ?
               WHERE id = ?`,
              now,
              now,
              ticketId,
            );
          } else {
            tx.run(
              `UPDATE ops_tickets
               SET status = 'ACKNOWLEDGED', version = version + 1, updated_at_ms = ?
               WHERE id = ?`,
              now,
              ticketId,
            );
          }

          this.insertOpsEvent(
            tx,
            String(ticket.campus_id),
            "TICKET",
            ticketId,
            `TICKET_${input.status}`,
            actor.userId,
            `Admin marked ticket ${input.status}.`,
            now,
          );

          const updated = tx.get<Row>("SELECT * FROM ops_tickets WHERE id = ?", ticketId)!;
          return this.hydrateTicket(tx, updated);
        },
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Activity, Summary & Live Dashboard Read Models
  // ---------------------------------------------------------------------------

  async getActivity(
    actor: AuthorizedSession,
    campusId?: Id,
    after?: string,
  ): Promise<OpsActivityEvent[]> {
    const targetCampus = requireAdminCampus(actor, campusId);
    return this.core.database.read(async (tx) => {
      const corePage = await this.core.readActivity(tx, actor, targetCampus, after);
      const coreEvents: OpsActivityEvent[] = corePage.events.map((e) => ({
        id: e.eventId,
        campusId: targetCampus,
        entityType: "DROP",
        entityId: e.dropId,
        action: e.type,
        actorLabel: "Core service",
        summary: `Drop event ${e.type}`,
        createdAt: e.occurredAt,
        source: "SIMULATED",
      }));

      const opsRows = tx.all<Row>(
        `SELECT * FROM ops_events WHERE campus_id = ? ORDER BY created_at_ms DESC, id DESC LIMIT 100`,
        targetCampus,
      );
      const opsEvents: OpsActivityEvent[] = opsRows.map((row) => ({
        id: String(row.id),
        campusId: String(row.campus_id),
        entityType: String(row.entity_type) as OpsActivityEvent["entityType"],
        entityId: String(row.entity_id),
        action: String(row.action),
        actorLabel: row.actor_id ? "Authenticated actor" : "System",
        summary: String(row.safe_summary),
        createdAt: isoFromMs(row.created_at_ms),
        source: "SIMULATED",
      }));

      return deduplicateEvents([...opsEvents, ...coreEvents]);
    });
  }

  async getSummary(actor: AuthorizedSession, campusId?: Id): Promise<OpsLiveSummary> {
    const targetCampus = requireAdminCampus(actor, campusId);
    return this.core.database.read(async (tx) => {
      const campus = tx.get<{ name: string }>("SELECT name FROM campuses WHERE id = ?", targetCampus);
      const dropIds = tx.all<{ id: string }>(
        "SELECT id FROM drops WHERE campus_id = ? ORDER BY created_at_ms ASC, id ASC",
        targetCampus,
      );
      const factsList: FinancialFacts[] = [];
      for (const row of dropIds) {
        factsList.push(await this.core.readFinancialFacts(tx, actor, row.id));
      }
      return this.aggregateSummary(targetCampus, campus?.name ?? "Demo Campus", factsList);
    });
  }

  async getDashboardData(actor: AuthorizedSession, campusId?: Id): Promise<OpsLiveDashboard> {
    const targetCampus = requireAdminCampus(actor, campusId);
    const coreDrops = await this.core.listDrops(actor);
    const staffDrops: StaffDrop[] = [];
    for (const d of coreDrops) {
      if (d.campusId === targetCampus) {
        staffDrops.push(await this.core.getStaffDrop(actor, d.id));
      }
    }

    const [summary, proposals, tickets, activity, clockRow] = await Promise.all([
      this.getSummary(actor, targetCampus),
      this.listProposals(actor),
      this.listTickets(actor),
      this.getActivity(actor, targetCampus),
      this.core.database.read(async (tx) =>
        tx.get<{ service_clock_ms: number; version: number }>(
          "SELECT service_clock_ms, version FROM demo_state WHERE id = 1",
        ),
      ),
    ]);

    return {
      mode: "CORE_CONNECTED",
      source: "SIMULATED",
      actor: {
        userId: actor.userId,
        role: actor.role,
        campusIds: [...actor.campusIds],
      },
      campusId: targetCampus,
      campusName: summary.campusName,
      serviceClock: clockRow ? isoFromMs(clockRow.service_clock_ms) : new Date().toISOString(),
      serviceClockVersion: clockRow ? Number(clockRow.version) : 1,
      serverTime: new Date().toISOString(),
      drops: staffDrops,
      summary,
      proposals,
      tickets,
      activity,
      unavailableActions: [
        "ETA revision endpoint (Drop.revisedEta is nullable placeholder only; use support delay tickets instead).",
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private aggregateSummary(
    campusId: Id,
    campusName: string,
    drops: FinancialFacts[],
  ): OpsLiveSummary {
    let totalActiveCommitments = 0;
    let totalFinalCount = 0;
    let totalCapturedCount = 0;
    let totalCollectedCount = 0;
    let totalHeldPaise = 0;
    let totalReleasedPaise = 0;
    let totalGrossPaise = 0;
    let totalRefundPaise = 0;
    let totalSettlementPaise = 0;
    let totalTaxPaise = 0;
    let totalSupportPaise = 0;
    let hasCaptured = false;
    let totalTripEstimatedPaise = 0;
    let allEstimatedCostsKnown = true;
    let totalTripActualPaise = 0;
    let allActualCostsKnown = true;
    let hasTrips = false;

    let hasProvisional = false;
    let summedContributionPaise = 0;

    for (const f of drops) {
      totalActiveCommitments += f.activeCount;
      totalFinalCount += f.finalCount ?? 0;
      totalCapturedCount += f.capturedCount;
      totalCollectedCount += f.collectedCount;
      totalHeldPaise += f.heldPaise;
      totalReleasedPaise += f.releasedPaise;
      totalGrossPaise += f.grossPaise;
      totalRefundPaise += f.refundPaise;
      if (f.capturedCount > 0) {
        hasCaptured = true;
        if (f.settlementPaise !== null) totalSettlementPaise += f.settlementPaise;
        if (f.taxPaise !== null) totalTaxPaise += f.taxPaise;
        if (f.supportPaise !== null) totalSupportPaise += f.supportPaise;
        if (f.provisional || f.contributionPaise === null) {
          hasProvisional = true;
        } else {
          summedContributionPaise += f.contributionPaise;
        }
      }
      for (const trip of f.trips) {
        hasTrips = true;
        if (trip.estimatedPaise === null) {
          allEstimatedCostsKnown = false;
        } else {
          totalTripEstimatedPaise += trip.estimatedPaise;
        }
        if (trip.actualPaise === null) {
          allActualCostsKnown = false;
        } else {
          totalTripActualPaise += trip.actualPaise;
        }
      }
    }

    const actualCostsComplete = hasTrips && allActualCostsKnown && !hasProvisional;
    const dataCompleteness =
      !hasCaptured || actualCostsComplete
        ? "COMPLETE"
        : "PROVISIONAL_MISSING_COSTS";

    // Use M2's authoritative FinancialFacts.contributionPaise & provisional flag.
    // Never substitute assumed or zero trip costs into confirmed contribution.
    const estimatedContributionPaise = hasCaptured
      ? actualCostsComplete
        ? summedContributionPaise
        : null
      : 0;

    return {
      campusId,
      campusName,
      source: "SIMULATED",
      dataCompleteness,
      activeDropCount: drops.length,
      totalActiveCommitments,
      totalFinalCount,
      totalCapturedCount,
      totalCollectedCount,
      totalHeldPaise,
      totalReleasedPaise,
      totalGrossPaise,
      totalRefundPaise,
      totalSettlementPaise: hasCaptured ? totalSettlementPaise : null,
      totalTaxPaise: hasCaptured ? totalTaxPaise : null,
      totalSupportPaise: hasCaptured ? totalSupportPaise : null,
      totalTripEstimatedPaise: hasTrips && allEstimatedCostsKnown ? totalTripEstimatedPaise : null,
      totalTripActualPaise: actualCostsComplete ? totalTripActualPaise : null,
      estimatedContributionPaise,
      drops,
    };
  }

  private async normalizeCreateProposalInput(
    actor: AuthorizedSession,
    raw: CreateProposalInput | Record<string, unknown>,
  ): Promise<CreateProposalInput> {
    const body = raw as Record<string, unknown>;
    if (Array.isArray(body.items)) {
      return raw as CreateProposalInput;
    }

    // Compatibility adapter for M2's /restaurant OpsPanel.tsx flat single-item payload:
    // { mealId, portion, customerPaise, settlementPaise, minimum, capacity, notes? }
    const campusId =
      typeof body.campusId === "string" && body.campusId.trim()
        ? body.campusId.trim()
        : actor.campusIds[0];
    if (!campusId) {
      throw new CoreError("INVALID_REQUEST", "No active campus scope found for this restaurant.");
    }

    const defaults = await this.core.database.read(async (tx) => {
      const point = tx.get<{ id: string }>(
        "SELECT id FROM pickup_points WHERE campus_id = ? AND is_active = 1 ORDER BY id LIMIT 1",
        campusId,
      );
      const clock = tx.get<{ service_clock_ms: number }>(
        "SELECT service_clock_ms FROM demo_state WHERE id = 1",
      );
      return { pointId: point?.id ?? null, clockMs: clock?.service_clock_ms ?? Date.now() };
    });

    const pointId =
      typeof body.pointId === "string" && body.pointId.trim()
        ? body.pointId.trim()
        : defaults.pointId;
    if (!pointId) {
      throw new CoreError("INVALID_TERMS", "No active pickup point found for this campus.");
    }

    // Default to next service day in IST (19:30 cutoff, 20:00–20:15 pickup)
    const istDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(defaults.clockMs + 24 * 60 * 60 * 1000));

    return {
      campusId,
      pointId,
      minimum: Number(body.minimum),
      capacity: Number(body.capacity),
      estimatedTripCostPaise:
        typeof body.estimatedTripCostPaise === "number" ? body.estimatedTripCostPaise : null,
      cutoffAt: typeof body.cutoffAt === "string" ? body.cutoffAt : `${istDate}T19:30:00+05:30`,
      pickupStartAt:
        typeof body.pickupStartAt === "string" ? body.pickupStartAt : `${istDate}T20:00:00+05:30`,
      pickupEndAt:
        typeof body.pickupEndAt === "string" ? body.pickupEndAt : `${istDate}T20:15:00+05:30`,
      items: [
        {
          mealId: String(body.mealId ?? ""),
          portion: String(body.portion ?? ""),
          customerPaise: Number(body.customerPaise),
          settlementPaise: Number(body.settlementPaise),
        },
      ],
    };
  }

  private assertProposalScope(actor: AuthorizedSession, row: Row): void {
    if (actor.role === "ADMIN") {
      if (!actor.campusIds.includes(String(row.campus_id))) {
        throw new CoreError("NOT_FOUND", "Proposal not found.");
      }
      return;
    }
    if (actor.role === "RESTAURANT") {
      if (!actor.branchId || actor.branchId !== String(row.branch_id)) {
        throw new CoreError("NOT_FOUND", "Proposal not found.");
      }
      return;
    }
    throw new CoreError("ACCESS_DENIED", "Staff role is required.");
  }

  private assertTicketScope(actor: AuthorizedSession, row: Row): void {
    if (actor.role === "ADMIN") {
      if (!actor.campusIds.includes(String(row.campus_id))) {
        throw new CoreError("NOT_FOUND", "Ticket not found.");
      }
      return;
    }
    if (String(row.creator_id) !== actor.userId) {
      throw new CoreError("NOT_FOUND", "Ticket not found.");
    }
  }

  private hydrateProposal(tx: SqliteTransaction, row: Row): OpsProposal {
    const proposalId = String(row.id);
    const revision = Number(row.revision);
    const items = tx.all<Row>(
      `SELECT pi.*, m.name AS meal_name
       FROM ops_proposal_items pi
       JOIN meals m ON m.id = pi.meal_id
       WHERE pi.proposal_id = ? AND pi.revision = ?
       ORDER BY pi.meal_id`,
      proposalId,
      revision,
    ).map((i): OpsProposalItem => ({
      mealId: String(i.meal_id),
      name: String(i.meal_name),
      portion: String(i.portion),
      customerPaise: Number(i.customer_paise),
      settlementPaise: Number(i.settlement_paise),
      taxPaise: Number(i.tax_paise),
      supportPaise: Number(i.support_paise),
    }));

    const decisions = tx.all<Row>(
      `SELECT * FROM ops_decisions WHERE proposal_id = ? ORDER BY revision ASC`,
      proposalId,
    ).map((d): OpsDecisionRecord => ({
      id: String(d.id),
      revision: Number(d.revision),
      decision: String(d.decision) as ProposalDecision,
      reason: String(d.reason),
      actorId: String(d.actor_id),
      createdAt: isoFromMs(d.created_at_ms),
    }));

    return {
      proposalId,
      branchId: String(row.branch_id),
      restaurant: String(row.restaurant_name),
      campusId: String(row.campus_id),
      pointId: String(row.point_id),
      pointLabel: String(row.point_label),
      minimum: Number(row.minimum_orders),
      capacity: Number(row.capacity),
      estimatedTripCount: 1,
      estimatedTripCostPaise:
        row.estimated_trip_cost_paise === null || row.estimated_trip_cost_paise === undefined
          ? null
          : Number(row.estimated_trip_cost_paise),
      cutoffAt: isoFromMs(row.cutoff_at_ms),
      pickupStartAt: isoFromMs(row.pickup_start_at_ms),
      pickupEndAt: isoFromMs(row.pickup_end_at_ms),
      status: String(row.status) as ProposalStatus,
      revision,
      version: Number(row.version),
      publishedDropId: row.published_drop_id ? String(row.published_drop_id) : null,
      items,
      decisions,
      createdAt: isoFromMs(row.created_at_ms),
      updatedAt: isoFromMs(row.updated_at_ms),
    };
  }

  private hydrateTicket(tx: SqliteTransaction, row: Row): OpsTicket {
    const ticketId = String(row.id);
    const messages = tx.all<Row>(
      `SELECT * FROM ops_messages WHERE ticket_id = ? ORDER BY created_at_ms ASC, id ASC`,
      ticketId,
    ).map((m): OpsTicketMessage => ({
      id: String(m.id),
      authorId: String(m.author_id),
      authorRole: String(m.author_role) as Role,
      body: String(m.body),
      createdAt: isoFromMs(m.created_at_ms),
    }));

    return {
      ticketId,
      campusId: String(row.campus_id),
      creatorId: String(row.creator_id),
      creatorRole: String(row.creator_role) as "STUDENT" | "RESTAURANT",
      orderId: row.order_id ? String(row.order_id) : null,
      dropId: row.drop_id ? String(row.drop_id) : null,
      type: String(row.type) as TicketType,
      subject: String(row.subject),
      status: String(row.status) as TicketStatus,
      version: Number(row.version),
      createdAt: isoFromMs(row.created_at_ms),
      updatedAt: isoFromMs(row.updated_at_ms),
      resolvedAt: row.resolved_at_ms ? isoFromMs(row.resolved_at_ms) : null,
      messages,
    };
  }

  private insertOpsEvent(
    tx: SqliteTransaction,
    campusId: Id,
    entityType: "PROPOSAL" | "TICKET" | "DROP",
    entityId: Id,
    action: string,
    actorId: Id | null,
    safeSummary: string,
    createdAtMs: number,
  ): void {
    tx.run(
      `INSERT INTO ops_events(id, campus_id, entity_type, entity_id, action, actor_id, safe_summary, created_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      campusId,
      entityType,
      entityId,
      action,
      actorId,
      safeSummary,
      createdAtMs,
    );
  }
}

export function getOpsService(): CampusDropsOps {
  // Always construct a fresh stateless instance in the caller's module chunk
  // so SSR and Route Handlers never share cross-chunk CoreError closures.
  return new CampusDropsOps();
}
