import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { DEMO_ID_MAP } from "../../../fixtures/core/seed";
import {
  type AdvanceDemoClockRequest,
  type CancelOrderRequest,
  type CloseUnclaimedRequest,
  type CloseUnclaimedResult,
  type DeliveryTrip,
  type Drop,
  type DropItem,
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
  type Session,
  type StaffDrop,
  type TripMutationRequest,
  type TripMutationResult,
  type ArriveTripRequest,
} from "@/contracts/v1";
import { CoreError } from "./errors";
import type { AuthorizedSession, BudgetResult, CorePort, DemoClockResult, PublishedTerms } from "./ports";
import { getCoreDatabase, type SqliteDatabase, type SqliteTransaction } from "./sqlite.mjs";
import { SqliteSessionAuthority } from "./session";

const DEFAULT_TAX_PAISE = 500;
const DEFAULT_SUPPORT_PAISE = 400;
const QUOTE_LIFETIME_MS = 10 * 60 * 1000;
const ACTIVE_ORDER_STATES = "'RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','COLLECTED','UNCLAIMED'";

type Row = Record<string, unknown>;
type DropRow = Row & {
  id: string;
  branch_id: string;
  campus_id: string;
  point_id: string;
  restaurant_name: string;
  point_label: string;
  cutoff_at_ms: number;
  pickup_start_at_ms: number;
  pickup_end_at_ms: number;
  revised_eta_ms: number | null;
  minimum_orders: number;
  capacity: number;
  status: Drop["status"];
  version: number;
  terms_version: string;
  confirmed_at_ms: number | null;
  final_count: number | null;
};
type ItemRow = Row & {
  id: string;
  drop_id: string;
  meal_id: string;
  name: string;
  portion: string;
  dietary: DropItem["dietary"];
  image: string;
  regular_total_paise: number | null;
  customer_paise: number;
  settlement_paise: number;
};
type OrderRow = Row & {
  id: string;
  drop_id: string;
  item_id: string;
  quote_id: string;
  amount_paise: number;
  status: Order["orderStatus"];
  payment_status: Order["paymentStatus"];
  version: number;
  reserved_at_ms: number;
  confirmed_at_ms: number | null;
};
type MealRecord = Row & { name: string; dietary: string; image: string; regular_total_paise: number };
type ReplayRow = Row & { request_hash: string; response_json: string };
type TripRow = Row & {
  id: string;
  drop_id: string;
  trip_number: number;
  capacity: number;
  status: DeliveryTrip["status"];
  estimated_cost_paise: number | null;
  actual_cost_paise: number | null;
  departed_at_ms: number | null;
  arrived_at_ms: number | null;
  assigned_count: number;
};

export interface CoreServiceOptions {
  failCapture?: (dropId: Id) => boolean;
}

export class CampusDropsCore implements CorePort<SqliteTransaction> {
  readonly sessions: SqliteSessionAuthority;
  constructor(readonly database: SqliteDatabase, private readonly options: CoreServiceOptions = {}) {
    this.sessions = new SqliteSessionAuthority(database);
  }

  async readMe(actor: AuthorizedSession): Promise<Session> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor);
      return this.sessions.publicSession(actor);
    });
  }

  async updateBudget(actor: AuthorizedSession, budgetPaise: Paise, expectedVersion: number): Promise<BudgetResult> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      if (!Number.isSafeInteger(budgetPaise) || budgetPaise < 100 || budgetPaise > 10_000_000) {
        throw new CoreError("INVALID_REQUEST", "budgetPaise must be an integer between 100 and 10000000.");
      }
      const current = tx.get<{ preference_version: number }>(
        "SELECT preference_version FROM profiles WHERE id = ? AND is_active = 1",
        actor.userId,
      );
      if (!current) throw new CoreError("AUTH_REQUIRED", "Student profile is inactive.");
      if (current.preference_version !== expectedVersion) {
        throw new CoreError("STALE_VERSION", "Refresh your budget before saving again.");
      }
      tx.run(
        "UPDATE profiles SET budget_paise = ?, preference_version = preference_version + 1 WHERE id = ?",
        budgetPaise,
        actor.userId,
      );
      const updated = tx.get<{ preference_version: number }>(
        "SELECT preference_version FROM profiles WHERE id = ?",
        actor.userId,
      );
      return { budgetPaise, preferenceVersion: updated!.preference_version };
    });
  }

  async listDrops(actor: AuthorizedSession): Promise<Drop[]> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor);
      const drops = this.scopedDropRows(tx, actor);
      return drops.map(row => this.publicDrop(tx, row));
    });
  }

  async getDrop(actor: AuthorizedSession, dropId: Id): Promise<Drop> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor);
      const row = tx.get<DropRow>("SELECT * FROM drops WHERE id = ?", dropId);
      if (!row || !this.dropVisibleToActor(row, actor)) throw new CoreError("NOT_FOUND", "Drop not found.");
      if (actor.role === "ADMIN") this.assertActiveCampusGrant(tx, actor, row.campus_id);
      return this.publicDrop(tx, row);
    });
  }

  async listRegularMenu(actor: AuthorizedSession): Promise<MenuMeal[]> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor);
      const scopes = this.scopesForActor(actor);
      if (!scopes.length) return [];
      if (actor.role === "ADMIN") scopes.forEach(campusId => this.assertActiveCampusGrant(tx, actor, campusId));
      const placeholders = scopes.map(() => "?").join(",");
      const branchPredicate = actor.role === "RESTAURANT" ? "AND m.branch_id = ?" : "";
      const params = actor.role === "RESTAURANT" ? [...scopes, actor.branchId!] : scopes;
      return tx.all<Row>(
        `SELECT m.id AS meal_id, m.branch_id, r.name AS restaurant, m.name, m.description,
                m.portion, m.dietary, m.image, m.regular_total_paise
         FROM meals m
         JOIN restaurants r ON r.id = m.branch_id AND r.is_active = 1
         JOIN restaurant_campuses rc ON rc.branch_id = m.branch_id AND rc.status = 'ACTIVE'
         WHERE m.is_active = 1 AND rc.campus_id IN (${placeholders}) ${branchPredicate}
         ORDER BY m.name`,
        ...params,
      ).map(row => ({
        mealId: String(row.meal_id),
        branchId: String(row.branch_id),
        restaurant: String(row.restaurant),
        name: String(row.name),
        description: String(row.description),
        portion: String(row.portion),
        dietary: row.dietary as MenuMeal["dietary"],
        image: String(row.image),
        regularTotalPaise: Number(row.regular_total_paise),
        currency: "INR" as const,
      }));
    });
  }

  async createQuote(actor: AuthorizedSession, request: QuoteRequest, requestKey: string): Promise<Quote> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      const fingerprint = this.fingerprint(request);
      return this.withReplay(tx, actor, "quote", requestKey, fingerprint, async () => {
        const serviceNow = this.serviceClock(tx);
        const expiresAtMs = serviceNow + QUOTE_LIFETIME_MS;
        if (request.kind === "REGULAR") {
          const meal = tx.get<Row>(
            `SELECT m.id, m.branch_id, m.regular_total_paise, m.portion
             FROM meals m JOIN restaurant_campuses rc ON rc.branch_id = m.branch_id AND rc.status = 'ACTIVE'
             WHERE m.id = ? AND m.is_active = 1 AND rc.campus_id = ?`,
            request.mealId,
            actor.campusIds[0]!,
          );
          if (!meal) throw new CoreError("NOT_FOUND", "Menu meal not found.");
          const quoteId = randomUUID();
          const totalPaise = Number(meal.regular_total_paise);
          tx.run(
            `INSERT INTO price_quotes(
              id, profile_id, kind, meal_id, food_paise, delivery_paise, fees_paise,
              tax_paise, discount_paise, total_paise, portion_snapshot, terms_version,
              comparable, expires_at_ms, created_at_ms
            ) VALUES (?, ?, 'REGULAR', ?, ?, 0, 0, 0, 0, ?, ?, 'REGULAR-v1', 0, ?, ?)`,
            quoteId,
            actor.userId,
            request.mealId,
            totalPaise,
            totalPaise,
            String(meal.portion),
            expiresAtMs,
            serviceNow,
          );
          return {
            quoteId,
            kind: "REGULAR",
            mealId: request.mealId,
            itemId: null,
            totalPaise,
            expiresAt: new Date(expiresAtMs).toISOString(),
            termsVersion: "REGULAR-v1",
            comparable: false,
            savingPaise: null,
            rescueOfferId: null,
          };
        }

        const drop = this.requireVisibleDrop(tx, actor, request.dropId);
        if (serviceNow >= drop.cutoff_at_ms) throw new CoreError("CLOSED", "This drop has reached its cutoff.");
        if (!["OPEN", "CONFIRMED"].includes(drop.status)) throw new CoreError("CLOSED", "This drop is no longer accepting reservations.");
        const dropQuoteExpiresAtMs = Math.min(expiresAtMs, drop.cutoff_at_ms);
        const item = tx.get<ItemRow>("SELECT * FROM drop_items WHERE drop_id = ? AND id = ?", request.dropId, request.itemId);
        if (!item) throw new CoreError("NOT_FOUND", "Drop item not found.");
        let regularQuoteId: string | null = null;
        let rescueOfferId: string | null = null;
        let comparable = false;
        let savingPaise: number | null = null;
        if (request.regularQuoteId) {
          const regular = tx.get<Row>(
            "SELECT * FROM price_quotes WHERE id = ? AND profile_id = ? AND kind = 'REGULAR'",
            request.regularQuoteId,
            actor.userId,
          );
          if (!regular || Number(regular.expires_at_ms) <= serviceNow) {
            throw new CoreError("QUOTE_EXPIRED", "The regular menu quote is missing or expired.");
          }
          if (String(regular.meal_id) !== item.meal_id || String(regular.portion_snapshot) !== item.portion) {
            throw new CoreError("INVALID_TERMS", "The regular and drop quotes do not describe the same serving.");
          }
          regularQuoteId = String(regular.id);
          comparable = true;
          savingPaise = Math.max(0, Number(regular.total_paise) - item.customer_paise);
          rescueOfferId = randomUUID();
        }
        const quoteId = randomUUID();
        tx.run(
          `INSERT INTO price_quotes(
            id, profile_id, kind, meal_id, drop_id, item_id, regular_quote_id,
            rescue_offer_id, food_paise, delivery_paise, fees_paise, tax_paise,
            discount_paise, total_paise, portion_snapshot, terms_version, comparable,
            expires_at_ms, created_at_ms
          ) VALUES (?, ?, 'DROP', ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?)`,
          quoteId,
          actor.userId,
          item.meal_id,
          request.dropId,
          request.itemId,
          regularQuoteId,
          rescueOfferId,
          item.customer_paise,
          item.customer_paise,
          item.portion,
          drop.terms_version,
          comparable ? 1 : 0,
          dropQuoteExpiresAtMs,
          serviceNow,
        );
        if (rescueOfferId && regularQuoteId) {
          tx.run(
            `INSERT INTO rescue_offers(id, profile_id, regular_quote_id, drop_quote_id,
              comparable, saving_paise, status, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, 'SHOWN', ?)`,
            rescueOfferId,
            actor.userId,
            regularQuoteId,
            quoteId,
            comparable ? 1 : 0,
            savingPaise,
            serviceNow,
          );
        }
        return {
          quoteId,
          kind: "DROP",
          mealId: item.meal_id,
          itemId: item.id,
          totalPaise: item.customer_paise,
          expiresAt: new Date(dropQuoteExpiresAtMs).toISOString(),
          termsVersion: drop.terms_version,
          comparable,
          savingPaise,
          rescueOfferId,
        };
      });
    });
  }

  async joinDrop(actor: AuthorizedSession, dropId: Id, request: JoinRequest, requestKey: string): Promise<Joined> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      const drop = this.requireVisibleDrop(tx, actor, dropId);
      const fingerprint = this.fingerprint({ dropId, ...request });
      return this.withReplay(tx, actor, `join:${dropId}`, requestKey, fingerprint, async () => {
        const serviceNow = this.serviceClock(tx);
        if (serviceNow >= drop.cutoff_at_ms || !["OPEN", "CONFIRMED"].includes(drop.status)) {
          throw new CoreError("CLOSED", "This drop is no longer accepting reservations.");
        }
        const quote = tx.get<Row>(
          "SELECT * FROM price_quotes WHERE id = ? AND profile_id = ? AND kind = 'DROP'",
          request.quoteId,
          actor.userId,
        );
        if (!quote || Number(quote.expires_at_ms) <= serviceNow) {
          throw new CoreError("QUOTE_EXPIRED", "Refresh the quote before joining.");
        }
        if (String(quote.drop_id) !== dropId || String(quote.item_id) !== request.itemId) {
          throw new CoreError("INVALID_TERMS", "Quote does not match this drop item.");
        }
        const item = tx.get<ItemRow>("SELECT * FROM drop_items WHERE drop_id = ? AND id = ?", dropId, request.itemId);
        if (!item || Number(quote.total_paise) !== item.customer_paise) {
          throw new CoreError("INVALID_TERMS", "Quoted item price is no longer valid.");
        }
        if (String(quote.terms_version) !== request.acceptedTermsVersion || request.acceptedTermsVersion !== drop.terms_version) {
          throw new CoreError("INVALID_TERMS", "Review and accept the current drop terms.");
        }
        const quoteRescueId = quote.rescue_offer_id ? String(quote.rescue_offer_id) : undefined;
        if (quoteRescueId !== request.rescueOfferId) {
          throw new CoreError("INVALID_TERMS", "Rescue offer consent does not match the quote.");
        }
        const budget = tx.get<{ budget_paise: number | null }>("SELECT budget_paise FROM profiles WHERE id = ?", actor.userId);
        if (budget?.budget_paise !== null && budget?.budget_paise !== undefined && item.customer_paise > budget.budget_paise) {
          throw new CoreError("ABOVE_BUDGET", "This quote is above your saved budget.");
        }
        const previous = tx.get<{ id: string }>("SELECT id FROM orders WHERE profile_id = ? AND drop_id = ?", actor.userId, dropId);
        if (previous) throw new CoreError("ALREADY_JOINED", "You already have a reservation for this drop.");
        const activeBefore = this.activeCount(tx, dropId);
        if (activeBefore >= drop.capacity) throw new CoreError("FULL", "This drop is full.");
        const orderId = actor.userId === DEMO_ID_MAP.STUDENT_10 && dropId === DEMO_ID_MAP.DROP_001
          ? DEMO_ID_MAP.ORDER_10
          : randomUUID();
        const attemptId = actor.userId === DEMO_ID_MAP.STUDENT_10 && dropId === DEMO_ID_MAP.DROP_001
          ? DEMO_ID_MAP.PAYMENT_10
          : randomUUID();
        tx.run(
          `INSERT INTO orders(
            id, profile_id, drop_id, item_id, quote_id, rescue_offer_id, amount_paise,
            status, payment_status, version, reserved_at_ms, created_at_ms, updated_at_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'RESERVED', 'AUTHORISED', 1, ?, ?, ?)`,
          orderId,
          actor.userId,
          dropId,
          request.itemId,
          request.quoteId,
          request.rescueOfferId ?? null,
          item.customer_paise,
          serviceNow,
          serviceNow,
          serviceNow,
        );
        tx.run(
          `INSERT INTO payment_attempts(id, order_id, attempt_number, amount_paise, status, provider, authorised_at_ms)
           VALUES (?, ?, 1, ?, 'AUTHORISED', 'LOCAL_SIMULATOR', ?)`,
          attemptId,
          orderId,
          item.customer_paise,
          serviceNow,
        );
        this.insertPaymentEvent(tx, attemptId, "AUTHORISED", item.customer_paise, serviceNow);
        tx.run(
          `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
           VALUES (?, ?, ?, NULL, 'RESERVED', 'Local simulated hold', ?)`,
          randomUUID(),
          orderId,
          actor.userId,
          serviceNow,
        );
        if (request.rescueOfferId) {
          tx.run("UPDATE rescue_offers SET status = 'ACCEPTED', responded_at_ms = ? WHERE id = ? AND profile_id = ?", serviceNow, request.rescueOfferId, actor.userId);
        }

        const activeCount = activeBefore + 1;
        let nextStatus = drop.status;
        let finalCount = drop.final_count;
        let confirmedAt = this.nullableNumber(drop.confirmed_at_ms);
        let lockedAt: number | null = null;
        if (drop.status === "OPEN" && activeCount >= drop.minimum_orders) {
          this.captureAuthorisedOrders(tx, dropId, serviceNow, orderId);
          nextStatus = "CONFIRMED";
          confirmedAt = serviceNow;
        } else if (drop.status === "CONFIRMED") {
          this.captureOrder(tx, orderId, serviceNow, true);
        }
        if (activeCount >= drop.capacity) {
          if (nextStatus === "OPEN") {
            this.captureAuthorisedOrders(tx, dropId, serviceNow, orderId);
            confirmedAt ??= serviceNow;
          }
          nextStatus = "LOCKED";
          finalCount = activeCount;
          lockedAt = serviceNow;
        }
        const version = drop.version + 1;
        tx.run(
          `UPDATE drops SET status = ?, version = ?, final_count = ?, confirmed_at_ms = ?,
             locked_at_ms = ?, updated_at_ms = ? WHERE id = ? AND version = ?`,
          nextStatus,
          version,
          finalCount,
          confirmedAt,
          lockedAt,
          serviceNow,
          dropId,
          drop.version,
        );
        if (drop.status === "OPEN" && (nextStatus === "CONFIRMED" || nextStatus === "LOCKED")) {
          this.insertDropEvent(tx, dropId, actor.userId, "CONFIRMED", version, serviceNow);
        }
        if (nextStatus === "LOCKED") {
          this.insertDropEvent(tx, dropId, actor.userId, "LOCKED", version, serviceNow);
          this.assignPlannedTrip(tx, dropId, activeCount, serviceNow);
        }
        const order = this.requireOrder(tx, orderId);
        const latestDrop = this.requireVisibleDrop(tx, actor, dropId);
        return { order: this.publicOrder(tx, order), drop: this.publicDrop(tx, latestDrop) };
      });
    });
  }

  async listOrders(actor: AuthorizedSession): Promise<Order[]> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      return tx.all<OrderRow>(
        "SELECT * FROM orders WHERE profile_id = ? ORDER BY reserved_at_ms DESC, id",
        actor.userId,
      ).map(row => this.publicOrder(tx, row));
    });
  }

  async getOrder(actor: AuthorizedSession, orderId: Id): Promise<Order> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      const order = tx.get<OrderRow>("SELECT * FROM orders WHERE id = ? AND profile_id = ?", orderId, actor.userId);
      if (!order) throw new CoreError("NOT_FOUND", "Order not found.");
      return this.publicOrder(tx, order);
    });
  }

  async cancelOrder(actor: AuthorizedSession, orderId: Id, request: CancelOrderRequest, requestKey: string): Promise<Order> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      const order = tx.get<OrderRow>("SELECT * FROM orders WHERE id = ? AND profile_id = ?", orderId, actor.userId);
      if (!order) throw new CoreError("NOT_FOUND", "Order not found.");
      return this.withReplay(tx, actor, `cancel:${orderId}`, requestKey, this.fingerprint(request), async () => {
        const current = this.requireOrder(tx, orderId);
        if (current.version !== request.expectedVersion) throw new CoreError("STALE_VERSION", "Refresh this order before cancelling.");
        const drop = this.requireVisibleDrop(tx, actor, current.drop_id);
        if (current.status !== "RESERVED" || current.payment_status !== "AUTHORISED" || drop.status !== "OPEN") {
          throw new CoreError("CLOSED", "The hold is confirmed or the drop is closed. Contact support for help.");
        }
        const serviceNow = this.serviceClock(tx);
        tx.run(
          "UPDATE orders SET status = 'CANCELLED', payment_status = 'RELEASED', version = version + 1, cancelled_at_ms = ?, updated_at_ms = ? WHERE id = ?",
          serviceNow,
          serviceNow,
          orderId,
        );
        const attempts = tx.all<{ id: string; amount_paise: number }>(
          "SELECT id, amount_paise FROM payment_attempts WHERE order_id = ? AND status = 'AUTHORISED'",
          orderId,
        );
        for (const attempt of attempts) {
          tx.run("UPDATE payment_attempts SET status = 'RELEASED', released_at_ms = ? WHERE id = ?", serviceNow, attempt.id);
          this.insertPaymentEvent(tx, attempt.id, "RELEASED", attempt.amount_paise, serviceNow);
        }
        tx.run("UPDATE drops SET version = version + 1, updated_at_ms = ? WHERE id = ?", serviceNow, current.drop_id);
        const dropVersion = tx.get<{ version: number }>("SELECT version FROM drops WHERE id = ?", current.drop_id)!.version;
        this.insertDropEvent(tx, current.drop_id, actor.userId, "RESERVATION_CANCELLED", dropVersion, serviceNow);
        tx.run(
          `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
           VALUES (?, ?, ?, 'RESERVED', 'CANCELLED', ?, ?)`,
          randomUUID(),
          orderId,
          actor.userId,
          request.reason.slice(0, 160),
          serviceNow,
        );
        return this.publicOrder(tx, this.requireOrder(tx, orderId));
      });
    });
  }

  async listKitchen(actor: AuthorizedSession): Promise<KitchenRecord[]> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor, "RESTAURANT");
      const rows = tx.all<DropRow>(
        `SELECT * FROM drops WHERE branch_id = ? AND campus_id IN (${actor.campusIds.map(() => "?").join(",")})
         ORDER BY cutoff_at_ms, id`,
        actor.branchId!,
        ...actor.campusIds,
      );
      return rows.map(row => {
        this.sessions.requireCampus(actor, row.campus_id);
        const drop = this.publicDrop(tx, row);
        const quantities = tx.all<Row>(
          `SELECT di.id AS item_id, di.settlement_paise,
                  sum(CASE WHEN o.status IN (${ACTIVE_ORDER_STATES}) THEN 1 ELSE 0 END) AS count
           FROM drop_items di LEFT JOIN orders o ON o.drop_id = di.drop_id AND o.item_id = di.id
           WHERE di.drop_id = ? GROUP BY di.id ORDER BY di.id`,
          row.id,
        ).map(item => ({
          itemId: String(item.item_id),
          count: Number(item.count ?? 0),
          settlementPaise: Number(item.settlement_paise),
        }));
        const stateCounts = tx.get<Row>(
          `SELECT
             sum(CASE WHEN status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed_count,
             sum(CASE WHEN status = 'PREPARING' THEN 1 ELSE 0 END) AS preparing_count,
             sum(CASE WHEN status = 'READY' THEN 1 ELSE 0 END) AS ready_count,
             sum(CASE WHEN status = 'IN_TRANSIT' THEN 1 ELSE 0 END) AS in_transit_count,
             sum(CASE WHEN status = 'COLLECTED' THEN 1 ELSE 0 END) AS collected_count
           FROM orders WHERE drop_id = ?`,
          row.id,
        )!;
        const serviceNow = this.serviceClock(tx);
        const pickupEligibleCount = tx.get<{ count: number }>(
          `SELECT count(*) AS count FROM orders o JOIN drops d ON d.id = o.drop_id
           JOIN trip_orders assn ON assn.order_id = o.id AND assn.unassigned_at_ms IS NULL
           JOIN delivery_trips trip ON trip.id = assn.trip_id AND trip.status = 'ARRIVED'
           WHERE o.drop_id = ? AND o.status = 'READY' AND o.payment_status = 'CAPTURED'
             AND d.pickup_start_at_ms <= ? AND ? < d.pickup_end_at_ms`,
          row.id,
          serviceNow,
          serviceNow,
        )!.count;
        const collectedCount = tx.get<{ count: number }>(
          "SELECT count(*) AS count FROM orders WHERE drop_id = ? AND status = 'COLLECTED'",
          row.id,
        )!.count;
        return {
          drop,
          quantities,
          confirmedCount: Number(stateCounts.confirmed_count ?? 0),
          preparingCount: Number(stateCounts.preparing_count ?? 0),
          readyCount: Number(stateCounts.ready_count ?? 0),
          inTransitCount: Number(stateCounts.in_transit_count ?? 0),
          pickupEligibleCount,
          estimatedSettlementPaise: quantities.reduce((sum, item) => sum + item.count * item.settlementPaise, 0),
          collectedCount,
          trips: this.tripRows(tx, row.id).map(trip => this.publicTrip(trip)),
        };
      });
    });
  }

  async getStaffDrop(actor: AuthorizedSession, dropId: Id): Promise<StaffDrop> {
    return this.database.read(async tx => {
      this.assertActorInTransaction(tx, actor);
      if (actor.role !== "ADMIN" && actor.role !== "RESTAURANT") {
        throw new CoreError("ACCESS_DENIED", "Staff access is required.");
      }
      const row = tx.get<DropRow>("SELECT * FROM drops WHERE id = ?", dropId);
      if (!row || !this.dropVisibleToActor(row, actor)) throw new CoreError("NOT_FOUND", "Drop not found.");
      if (actor.role === "ADMIN") this.assertActiveCampusGrant(tx, actor, row.campus_id);
      const trips = this.tripRows(tx, dropId).map(trip => this.publicTrip(trip));
      return { ...this.publicDrop(tx, row), trips };
    });
  }

  async transitionRestaurantDrop(
    actor: AuthorizedSession,
    dropId: Id,
    request: RestaurantDropTransitionRequest,
    requestKey: string,
  ): Promise<RestaurantDropTransitionResult> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "RESTAURANT");
      const drop = this.requireVisibleDrop(tx, actor, dropId);
      this.sessions.requireBranch(actor, drop.branch_id);
      const fingerprint = this.fingerprint({ dropId, ...request });
      return this.withReplay(tx, actor, `restaurant-transition:${dropId}`, requestKey, fingerprint, async () => {
        if (drop.version !== request.expectedVersion) throw new CoreError("STALE_VERSION", "Refresh this drop before changing preparation status.");
        const serviceNow = this.serviceClock(tx);
        const transition = request.action === "START_PREPARING"
          ? { from: "CONFIRMED", dropFrom: "LOCKED", to: "PREPARING", dropTo: "PREPARING", event: "PREPARING" }
          : { from: "PREPARING", dropFrom: "PREPARING", to: "READY", dropTo: "READY", event: "READY" };
        if (drop.status !== transition.dropFrom) {
          throw new CoreError("INVALID_TRANSITION", `${request.action} is not valid from ${drop.status}.`);
        }
        const orders = tx.all<{ id: string }>(
          "SELECT id FROM orders WHERE drop_id = ? AND status = ? AND payment_status = 'CAPTURED' ORDER BY id",
          dropId,
          transition.from,
        );
        if (!orders.length) throw new CoreError("NOT_READY", "No captured orders are ready for this kitchen transition.");
        for (const order of orders) {
          tx.run(
            "UPDATE orders SET status = ?, version = version + 1, updated_at_ms = ? WHERE id = ? AND status = ?",
            transition.to,
            serviceNow,
            order.id,
            transition.from,
          );
          tx.run(
            `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            randomUUID(),
            order.id,
            actor.userId,
            transition.from,
            transition.to,
            `Restaurant ${request.action.toLowerCase().replaceAll("_", " ")}`,
            serviceNow,
          );
        }
        const nextVersion = drop.version + 1;
        const update = tx.run(
          "UPDATE drops SET status = ?, version = ?, updated_at_ms = ? WHERE id = ? AND version = ?",
          transition.dropTo,
          nextVersion,
          serviceNow,
          dropId,
          drop.version,
        );
        if (update.changes !== 1) throw new CoreError("STALE_VERSION", "This drop changed during the kitchen update.");
        this.insertDropEvent(tx, dropId, actor.userId, transition.event, nextVersion, serviceNow);
        const latest = this.requireVisibleDrop(tx, actor, dropId);
        return { drop: this.publicDrop(tx, latest), updatedOrderCount: orders.length };
      });
    });
  }

  async dispatchTrip(
    actor: AuthorizedSession,
    tripId: Id,
    request: TripMutationRequest,
    requestKey: string,
  ): Promise<TripMutationResult> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "ADMIN");
      const trip = tx.get<TripRow>(
        `SELECT t.*, (SELECT count(*) FROM trip_orders assn WHERE assn.trip_id = t.id AND assn.unassigned_at_ms IS NULL) AS assigned_count
         FROM delivery_trips t WHERE t.id = ?`,
        tripId,
      );
      if (!trip) throw new CoreError("NOT_FOUND", "Delivery trip not found.");
      const drop = this.requireVisibleDrop(tx, actor, trip.drop_id);
      this.assertActiveCampusGrant(tx, actor, drop.campus_id);
      const fingerprint = this.fingerprint({ tripId, ...request });
      return this.withReplay(tx, actor, `trip-dispatch:${tripId}`, requestKey, fingerprint, async () => {
        if (drop.version !== request.expectedDropVersion) throw new CoreError("STALE_VERSION", "Refresh this drop before dispatching the trip.");
        if (!(["PLANNED", "LOADED"] as const).includes(trip.status as "PLANNED" | "LOADED")) {
          throw new CoreError("INVALID_TRANSITION", `Trip dispatch is not valid from ${trip.status}.`);
        }
        if (drop.status !== "READY" && drop.status !== "HANDED_OVER") {
          throw new CoreError("NOT_READY", "The drop must be READY or already handing over another trip before dispatch.");
        }
        const assigned = tx.all<{ id: string; status: Order["orderStatus"]; payment_status: string }>(
          `SELECT o.id, o.status, o.payment_status FROM trip_orders assn
           JOIN orders o ON o.id = assn.order_id
           WHERE assn.trip_id = ? AND assn.unassigned_at_ms IS NULL ORDER BY o.id`,
          tripId,
        );
        if (assigned.length > trip.capacity) throw new CoreError("TRIP_CAPACITY", "Assigned orders exceed this trip's meal capacity.");
        if (!assigned.length) throw new CoreError("INVALID_TRANSITION", "An empty trip cannot be dispatched.");
        if (assigned.some(order => order.status !== "READY" || order.payment_status !== "CAPTURED")) {
          throw new CoreError("NOT_READY", "Every assigned order must be captured and READY before dispatch.");
        }
        const serviceNow = this.serviceClock(tx);
        tx.run("UPDATE delivery_trips SET status = 'DEPARTED', departed_at_ms = ? WHERE id = ?", serviceNow, tripId);
        for (const order of assigned) {
          tx.run("UPDATE orders SET status = 'IN_TRANSIT', version = version + 1, updated_at_ms = ? WHERE id = ?", serviceNow, order.id);
          tx.run(
            `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
             VALUES (?, ?, ?, 'READY', 'IN_TRANSIT', 'Simulated trip dispatched', ?)`,
            randomUUID(), order.id, actor.userId, serviceNow,
          );
        }
        const nextVersion = drop.version + 1;
        tx.run("UPDATE drops SET status = 'HANDED_OVER', version = ?, updated_at_ms = ? WHERE id = ? AND version = ?", nextVersion, serviceNow, drop.id, drop.version);
        this.insertDropEvent(tx, drop.id, actor.userId, "HANDED_OVER", nextVersion, serviceNow);
        const latestDrop = this.requireVisibleDrop(tx, actor, drop.id);
        const latestTrip = this.tripRows(tx, drop.id).find(item => item.id === tripId)!;
        return {
          drop: this.publicDrop(tx, latestDrop),
          trip: this.publicTrip(latestTrip),
          updatedOrderCount: assigned.length,
          pickupEligibleCount: 0,
        };
      });
    });
  }

  async arriveTrip(
    actor: AuthorizedSession,
    tripId: Id,
    request: ArriveTripRequest,
    requestKey: string,
  ): Promise<TripMutationResult> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "ADMIN");
      const trip = tx.get<TripRow>(
        `SELECT t.*, (SELECT count(*) FROM trip_orders assn WHERE assn.trip_id = t.id AND assn.unassigned_at_ms IS NULL) AS assigned_count
         FROM delivery_trips t WHERE t.id = ?`,
        tripId,
      );
      if (!trip) throw new CoreError("NOT_FOUND", "Delivery trip not found.");
      const drop = this.requireVisibleDrop(tx, actor, trip.drop_id);
      this.assertActiveCampusGrant(tx, actor, drop.campus_id);
      const fingerprint = this.fingerprint({ tripId, ...request });
      return this.withReplay(tx, actor, `trip-arrive:${tripId}`, requestKey, fingerprint, async () => {
        if (drop.version !== request.expectedDropVersion) throw new CoreError("STALE_VERSION", "Refresh this drop before recording arrival.");
        if (trip.status !== "DEPARTED") throw new CoreError("INVALID_TRANSITION", `Trip arrival is not valid from ${trip.status}.`);
        if (request.actualCostPaise !== null && (!Number.isSafeInteger(request.actualCostPaise) || request.actualCostPaise < 0 || request.actualCostPaise > 100_000_000)) {
          throw new CoreError("INVALID_REQUEST", "actualCostPaise must be null or an integer between 0 and 100000000.");
        }
        const assigned = tx.all<{ id: string; status: Order["orderStatus"] }>(
          `SELECT o.id, o.status FROM trip_orders assn JOIN orders o ON o.id = assn.order_id
           WHERE assn.trip_id = ? AND assn.unassigned_at_ms IS NULL ORDER BY o.id`,
          tripId,
        );
        if (!assigned.length || assigned.some(order => order.status !== "IN_TRANSIT")) {
          throw new CoreError("NOT_READY", "Every assigned order must be in transit before arrival.");
        }
        const serviceNow = this.serviceClock(tx);
        tx.run(
          "UPDATE delivery_trips SET status = 'ARRIVED', actual_cost_paise = ?, arrived_at_ms = ? WHERE id = ? AND status = 'DEPARTED'",
          request.actualCostPaise,
          serviceNow,
          tripId,
        );
        for (const order of assigned) {
          tx.run("UPDATE orders SET status = 'READY', version = version + 1, updated_at_ms = ? WHERE id = ?", serviceNow, order.id);
          tx.run(
            `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
             VALUES (?, ?, ?, 'IN_TRANSIT', 'READY', 'Simulated trip arrived', ?)`,
            randomUUID(), order.id, actor.userId, serviceNow,
          );
        }
        const nextVersion = drop.version + 1;
        tx.run("UPDATE drops SET version = ?, updated_at_ms = ? WHERE id = ? AND version = ?", nextVersion, serviceNow, drop.id, drop.version);
        this.insertDropEvent(tx, drop.id, actor.userId, "TRIP_ARRIVED", nextVersion, serviceNow);
        const latestDrop = this.requireVisibleDrop(tx, actor, drop.id);
        const latestTrip = this.tripRows(tx, drop.id).find(item => item.id === tripId)!;
        return {
          drop: this.publicDrop(tx, latestDrop),
          trip: this.publicTrip(latestTrip),
          updatedOrderCount: assigned.length,
          pickupEligibleCount: this.pickupEligibleCount(tx, drop.id, serviceNow),
        };
      });
    });
  }

  async issuePickupCredential(actor: AuthorizedSession, orderId: Id, requestKey: string): Promise<PickupCredential> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "STUDENT");
      const row = tx.get<Row & {
        drop_id: string;
        campus_id: string;
        status: Order["orderStatus"];
        payment_status: Order["paymentStatus"];
        pickup_start_at_ms: number;
        pickup_end_at_ms: number;
        trip_id: string;
      }>(
        `SELECT o.drop_id, o.status, o.payment_status, d.campus_id, d.pickup_start_at_ms, d.pickup_end_at_ms,
                assn.trip_id, trip.status AS trip_status
         FROM orders o JOIN drops d ON d.id = o.drop_id
         JOIN trip_orders assn ON assn.order_id = o.id AND assn.unassigned_at_ms IS NULL
         JOIN delivery_trips trip ON trip.id = assn.trip_id
         WHERE o.id = ? AND o.profile_id = ?`,
        orderId,
        actor.userId,
      );
      if (!row) throw new CoreError("NOT_FOUND", "Order not found.");
      this.sessions.requireCampus(actor, row.campus_id);
      if (row.payment_status !== "CAPTURED" || row.status !== "READY" || row.trip_status !== "ARRIVED") {
        throw new CoreError("NOT_READY", "Pickup credential is available after the assigned trip arrives and the order is READY.");
      }
      const serviceNow = this.serviceClock(tx);
      if (serviceNow < row.pickup_start_at_ms) throw new CoreError("NOT_READY", "Pickup is not open yet.");
      if (serviceNow >= row.pickup_end_at_ms) throw new CoreError("CREDENTIAL_EXPIRED", "The pickup window has ended.");
      const fingerprint = this.fingerprint({ orderId });
      const operation = `pickup-credential:${orderId}`;
      const existingReplay = tx.get<ReplayRow>(
        "SELECT request_hash, response_json FROM idempotency_keys WHERE profile_id = ? AND operation = ? AND request_key = ?",
        actor.userId,
        operation,
        requestKey,
      );
      if (existingReplay) {
        if (existingReplay.request_hash !== fingerprint) throw new CoreError("KEY_REUSED", "Idempotency key was already used for a different order.");
        const safeResult = JSON.parse(existingReplay.response_json) as { claimId: string; orderId: string; tripId: string; expiresAt: string };
        return { orderId: safeResult.orderId, tripId: safeResult.tripId, expiresAt: safeResult.expiresAt, credential: this.signPickupCredential(safeResult.claimId) };
      }
      let claim = tx.get<{ id: string; expires_at_ms: number }>(
        "SELECT id, expires_at_ms FROM pickup_claims WHERE order_id = ? AND revoked_at_ms IS NULL AND redeemed_at_ms IS NULL",
        orderId,
      );
      if (!claim) {
        const claimId = randomUUID();
        const credential = this.signPickupCredential(claimId);
        const tokenHash = createHash("sha256").update(credential, "utf8").digest("hex");
        tx.run(
          "INSERT INTO pickup_claims(id, order_id, token_hash, expires_at_ms) VALUES (?, ?, ?, ?)",
          claimId,
          orderId,
          tokenHash,
          row.pickup_end_at_ms,
        );
        claim = { id: claimId, expires_at_ms: row.pickup_end_at_ms };
      }
      const safeResult = {
        claimId: claim.id,
        orderId,
        tripId: row.trip_id,
        expiresAt: new Date(claim.expires_at_ms).toISOString(),
      };
      tx.run(
        `INSERT INTO idempotency_keys(profile_id, operation, request_key, request_hash, response_json, status_code, resource_id, created_at_ms)
         VALUES (?, ?, ?, ?, ?, 200, ?, ?)`,
        actor.userId,
        operation,
        requestKey,
        fingerprint,
        JSON.stringify(safeResult),
        claim.id,
        Date.now(),
      );
      return { orderId, tripId: row.trip_id, expiresAt: safeResult.expiresAt, credential: this.signPickupCredential(claim.id) };
    });
  }

  async redeemPickup(actor: AuthorizedSession, request: RedeemPickupRequest, requestKey: string): Promise<PickupRedemption> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "ADMIN");
      const claimId = this.verifyPickupCredential(request.credential);
      const fingerprint = this.fingerprint({ credential: request.credential });
      return this.withReplay(tx, actor, "pickup-redeem", requestKey, fingerprint, async () => {
        const row = tx.get<Row & {
          token_hash: string;
          expires_at_ms: number;
          redeemed_at_ms: number | null;
          revoked_at_ms: number | null;
          order_id: string;
          order_status: Order["orderStatus"];
          payment_status: Order["paymentStatus"];
          drop_id: string;
          campus_id: string;
          trip_id: string;
          trip_status: DeliveryTrip["status"];
          pickup_start_at_ms: number;
          pickup_end_at_ms: number;
        }>(
          `SELECT claim.token_hash, claim.expires_at_ms, claim.redeemed_at_ms, claim.revoked_at_ms,
                  o.id AS order_id, o.status AS order_status, o.payment_status,
                  d.id AS drop_id, d.campus_id, d.pickup_start_at_ms, d.pickup_end_at_ms,
                  assn.trip_id, trip.status AS trip_status
           FROM pickup_claims claim JOIN orders o ON o.id = claim.order_id
           JOIN drops d ON d.id = o.drop_id
           JOIN trip_orders assn ON assn.order_id = o.id AND assn.unassigned_at_ms IS NULL
           JOIN delivery_trips trip ON trip.id = assn.trip_id
           WHERE claim.id = ?`,
          claimId,
        );
        if (!row || row.revoked_at_ms !== null || row.token_hash !== createHash("sha256").update(request.credential, "utf8").digest("hex")) {
          throw new CoreError("INVALID_CREDENTIAL", "Pickup credential is invalid.");
        }
        const drop = this.requireVisibleDrop(tx, actor, row.drop_id);
        this.assertActiveCampusGrant(tx, actor, drop.campus_id);
        if (row.redeemed_at_ms !== null) throw new CoreError("CREDENTIAL_USED", "Pickup credential has already been redeemed.");
        const serviceNow = this.serviceClock(tx);
        if (serviceNow >= row.expires_at_ms || serviceNow >= row.pickup_end_at_ms) {
          throw new CoreError("CREDENTIAL_EXPIRED", "Pickup credential has expired.");
        }
        if (serviceNow < row.pickup_start_at_ms) throw new CoreError("NOT_READY", "The pickup window is not open yet.");
        if (row.trip_status !== "ARRIVED" || row.order_status !== "READY" || row.payment_status !== "CAPTURED") {
          throw new CoreError("NOT_READY", "The captured order has not arrived and become pickup-ready.");
        }
        const redeemed = tx.run(
          "UPDATE pickup_claims SET redeemed_at_ms = ?, redeemed_by_profile_id = ? WHERE id = ? AND redeemed_at_ms IS NULL AND revoked_at_ms IS NULL",
          serviceNow,
          actor.userId,
          claimId,
        );
        if (redeemed.changes !== 1) throw new CoreError("CREDENTIAL_USED", "Pickup credential has already been redeemed.");
        tx.run(
          "UPDATE orders SET status = 'COLLECTED', collected_at_ms = ?, version = version + 1, updated_at_ms = ? WHERE id = ? AND status = 'READY'",
          serviceNow,
          serviceNow,
          row.order_id,
        );
        tx.run(
          `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
           VALUES (?, ?, ?, 'READY', 'COLLECTED', 'Pickup credential redeemed', ?)`,
          randomUUID(),
          row.order_id,
          actor.userId,
          serviceNow,
        );
        const uncollected = tx.get<{ count: number }>(
          `SELECT count(*) AS count FROM orders WHERE drop_id = ? AND status IN ('RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','UNCLAIMED')`,
          row.drop_id,
        )!.count;
        const nextStatus = uncollected === 0 ? "COMPLETE" : "HANDED_OVER";
        const latestDropVersion = drop.version + 1;
        tx.run("UPDATE drops SET status = ?, version = ?, updated_at_ms = ? WHERE id = ? AND version = ?", nextStatus, latestDropVersion, serviceNow, drop.id, drop.version);
        this.insertDropEvent(tx, drop.id, actor.userId, "PICKUP_REDEEMED", latestDropVersion, serviceNow);
        if (nextStatus === "COMPLETE") this.insertDropEvent(tx, drop.id, actor.userId, "COMPLETE", latestDropVersion, serviceNow);
        const latestOrder = this.requireOrder(tx, row.order_id);
        const latestDrop = this.requireVisibleDrop(tx, actor, drop.id);
        return {
          order: this.publicOrder(tx, latestOrder),
          drop: this.publicDrop(tx, latestDrop),
          tripId: row.trip_id,
          redeemedAt: new Date(serviceNow).toISOString(),
        };
      });
    });
  }

  async closeUnclaimed(
    actor: AuthorizedSession,
    dropId: Id,
    request: CloseUnclaimedRequest,
    requestKey: string,
  ): Promise<CloseUnclaimedResult> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "ADMIN");
      const drop = this.requireVisibleDrop(tx, actor, dropId);
      this.assertActiveCampusGrant(tx, actor, drop.campus_id);
      const fingerprint = this.fingerprint({ dropId, ...request });
      return this.withReplay(tx, actor, `close-unclaimed:${dropId}`, requestKey, fingerprint, async () => {
        if (drop.version !== request.expectedVersion) throw new CoreError("STALE_VERSION", "Refresh this drop before closing unclaimed meals.");
        if (drop.status !== "HANDED_OVER") throw new CoreError("INVALID_TRANSITION", `Unclaimed closure is not valid from ${drop.status}.`);
        const serviceNow = this.serviceClock(tx);
        if (serviceNow < drop.pickup_end_at_ms) throw new CoreError("CLOSED", "Unclaimed meals can be closed after the pickup window ends.");
        const pendingTrips = tx.get<{ count: number }>(
          "SELECT count(*) AS count FROM delivery_trips WHERE drop_id = ? AND status NOT IN ('ARRIVED','CLOSED')",
          dropId,
        )!.count;
        if (pendingTrips > 0) throw new CoreError("NOT_READY", "Every trip must arrive or close before unclaimed meals can be recorded.");
        const unclaimed = tx.all<{ id: string; status: Order["orderStatus"] }>(
          "SELECT id, status FROM orders WHERE drop_id = ? AND status IN ('READY','IN_TRANSIT') ORDER BY id",
          dropId,
        );
        for (const order of unclaimed) {
          tx.run("UPDATE orders SET status = 'UNCLAIMED', version = version + 1, updated_at_ms = ? WHERE id = ?", serviceNow, order.id);
          tx.run("UPDATE pickup_claims SET revoked_at_ms = ? WHERE order_id = ? AND redeemed_at_ms IS NULL AND revoked_at_ms IS NULL", serviceNow, order.id);
          tx.run(
            `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
             VALUES (?, ?, ?, ?, 'UNCLAIMED', 'Pickup window ended', ?)`,
            randomUUID(), order.id, actor.userId, order.status, serviceNow,
          );
        }
        const nextStatus = unclaimed.length ? "CLOSED_WITH_UNCLAIMED" : "COMPLETE";
        const nextVersion = drop.version + 1;
        tx.run("UPDATE drops SET status = ?, version = ?, updated_at_ms = ? WHERE id = ? AND version = ?", nextStatus, nextVersion, serviceNow, dropId, drop.version);
        this.insertDropEvent(tx, dropId, actor.userId, nextStatus, nextVersion, serviceNow);
        const latest = this.requireVisibleDrop(tx, actor, dropId);
        return { drop: this.publicDrop(tx, latest), unclaimedOrderIds: unclaimed.map(order => order.id) };
      });
    });
  }

  async advanceDemoClock(actor: AuthorizedSession, request: AdvanceDemoClockRequest): Promise<DemoClockResult> {
    return this.database.transaction(async tx => {
      this.assertActorInTransaction(tx, actor, "ADMIN");
      const targetMs = parseInstant(request.targetAt, "targetAt");
      const current = tx.get<{ service_clock_ms: number; version: number }>("SELECT service_clock_ms, version FROM demo_state WHERE id = 1");
      if (!current) throw new CoreError("UNAVAILABLE", "Demo clock has not been initialized.");
      if (current.version !== request.expectedVersion) throw new CoreError("STALE_VERSION", "Refresh the demo clock before advancing it.");
      if (targetMs < current.service_clock_ms) throw new CoreError("INVALID_TERMS", "The demo clock cannot move backwards.");
      tx.run("UPDATE demo_state SET service_clock_ms = ?, updated_at_ms = ?, version = version + 1 WHERE id = 1", targetMs, Date.now());
      const closedDropIds = this.closeDueDrops(tx, targetMs);
      return { serviceTime: new Date(targetMs).toISOString(), version: current.version + 1, closedDropIds };
    });
  }

  async readFinancialFacts(tx: SqliteTransaction, actor: AuthorizedSession, dropId: Id): Promise<FinancialFacts> {
    this.assertActorInTransaction(tx, actor, "ADMIN");
    const drop = this.requireVisibleDrop(tx, actor, dropId);
    this.assertActiveCampusGrant(tx, actor, drop.campus_id);
    const totals = tx.get<Row>(
      `SELECT
        (SELECT count(*) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
         WHERE o.drop_id = ? AND pa.captured_at_ms IS NOT NULL) AS captured_count,
        (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
         WHERE o.drop_id = ? AND pa.status = 'AUTHORISED') AS held_paise,
        (SELECT coalesce(sum(pe.amount_paise), 0) FROM payment_events pe JOIN payment_attempts pa ON pa.id = pe.payment_attempt_id
         JOIN orders o ON o.id = pa.order_id WHERE o.drop_id = ? AND pe.event_type = 'RELEASED') AS released_paise,
        (SELECT coalesce(sum(pe.amount_paise), 0) FROM payment_events pe JOIN payment_attempts pa ON pa.id = pe.payment_attempt_id
         JOIN orders o ON o.id = pa.order_id WHERE o.drop_id = ? AND pe.event_type = 'CAPTURED') AS gross_paise,
        (SELECT coalesce(sum(pe.amount_paise), 0) FROM payment_events pe JOIN payment_attempts pa ON pa.id = pe.payment_attempt_id
         JOIN orders o ON o.id = pa.order_id WHERE o.drop_id = ? AND pe.event_type = 'REFUNDED') AS refund_paise,
        (SELECT coalesce(sum(di.settlement_paise), 0) FROM orders o JOIN drop_items di ON di.drop_id = o.drop_id AND di.id = o.item_id
         WHERE o.drop_id = ? AND o.payment_status = 'CAPTURED') AS settlement_paise,
        (SELECT coalesce(sum(di.tax_paise), 0) FROM orders o JOIN drop_items di ON di.drop_id = o.drop_id AND di.id = o.item_id
         WHERE o.drop_id = ? AND o.payment_status = 'CAPTURED') AS tax_paise,
        (SELECT coalesce(sum(di.support_paise), 0) FROM orders o JOIN drop_items di ON di.drop_id = o.drop_id AND di.id = o.item_id
         WHERE o.drop_id = ? AND o.payment_status = 'CAPTURED') AS support_paise,
        (SELECT count(*) FROM orders WHERE drop_id = ? AND status = 'COLLECTED') AS collected_count`,
      dropId, dropId, dropId, dropId, dropId, dropId, dropId, dropId, dropId,
    )!;
    const trips = tx.all<Row>(
      "SELECT id, estimated_cost_paise, actual_cost_paise FROM delivery_trips WHERE drop_id = ? ORDER BY trip_number",
      dropId,
    ).map(trip => ({
      tripId: String(trip.id),
      estimatedPaise: trip.estimated_cost_paise === null ? null : Number(trip.estimated_cost_paise),
      actualPaise: trip.actual_cost_paise === null ? null : Number(trip.actual_cost_paise),
    }));
    const activeCount = this.activeCount(tx, dropId);
    const capturedCount = Number(totals.captured_count ?? 0);
    const grossPaise = Number(totals.gross_paise ?? 0);
    const refundPaise = Number(totals.refund_paise ?? 0);
    const settlementPaise = capturedCount === 0 ? null : Number(totals.settlement_paise ?? 0);
    const taxPaise = capturedCount === 0 ? null : Number(totals.tax_paise ?? 0);
    const supportPaise = capturedCount === 0 ? null : Number(totals.support_paise ?? 0);
    const completeCosts = trips.length > 0 && trips.every(trip => trip.actualPaise !== null);
    const hasAllComponents = completeCosts && settlementPaise !== null && taxPaise !== null && supportPaise !== null;
    const actualTripCostTotal = hasAllComponents ? trips.reduce((sum, trip) => sum + (trip.actualPaise ?? 0), 0) : null;
    const contributionPaise = hasAllComponents && actualTripCostTotal !== null
      ? grossPaise - refundPaise - settlementPaise - taxPaise - supportPaise - actualTripCostTotal
      : null;
    return {
      dropId,
      version: drop.version,
      source: "SIMULATED",
      activeCount,
      finalCount: drop.final_count,
      capturedCount,
      collectedCount: Number(totals.collected_count ?? 0),
      heldPaise: Number(totals.held_paise ?? 0),
      releasedPaise: Number(totals.released_paise ?? 0),
      grossPaise,
      refundPaise,
      settlementPaise,
      taxPaise,
      supportPaise,
      trips,
      completeCosts,
      provisional: !hasAllComponents,
      contributionPaise,
    };
  }

  async readActivity(
    tx: SqliteTransaction,
    actor: AuthorizedSession,
    campusId: Id,
    after?: string,
  ): Promise<{ events: { eventId: Id; dropId: Id; type: string; occurredAt: Instant }[]; nextCursor?: string }> {
    this.assertActorInTransaction(tx, actor, "ADMIN");
    this.sessions.requireCampus(actor, campusId);
    this.assertActiveCampusGrant(tx, actor, campusId);
    const cursor = after ? decodeCursor(after) : null;
    const rows = tx.all<Row>(
      `SELECT e.id AS event_id, e.drop_id, e.event_type AS type, e.occurred_at_ms
       FROM drop_events e JOIN drops d ON d.id = e.drop_id
       WHERE d.campus_id = ? AND (? IS NULL OR e.occurred_at_ms > ? OR (e.occurred_at_ms = ? AND e.id > ?))
       ORDER BY e.occurred_at_ms, e.id LIMIT 101`,
      campusId,
      cursor?.occurredAtMs ?? null,
      cursor?.occurredAtMs ?? null,
      cursor?.occurredAtMs ?? null,
      cursor?.eventId ?? "",
    );
    const hasMore = rows.length > 100;
    const page = rows.slice(0, 100).map(row => ({
      eventId: String(row.event_id),
      dropId: String(row.drop_id),
      type: String(row.type),
      occurredAt: new Date(Number(row.occurred_at_ms)).toISOString(),
    }));
    const last = page.at(-1);
    return {
      events: page,
      ...(hasMore && last ? { nextCursor: encodeCursor({ occurredAtMs: Date.parse(last.occurredAt), eventId: last.eventId }) } : {}),
    };
  }

  async publishApprovedDrop(
    tx: SqliteTransaction,
    proposalId: Id,
    revision: number,
    terms: PublishedTerms,
  ): Promise<{ dropId: Id }> {
    if (!proposalId || !Number.isSafeInteger(revision) || revision < 1) {
      throw new CoreError("INVALID_TERMS", "Proposal ID and positive revision are required.");
    }
    const existing = tx.get<{ id: string; source_revision: number | null }>(
      "SELECT id, source_revision FROM drops WHERE source_proposal_id = ?",
      proposalId,
    );
    if (existing) {
      if (existing.source_revision !== revision) throw new CoreError("STALE_VERSION", "A different proposal revision is already published.");
      return { dropId: existing.id };
    }
    validatePublishedTerms(terms);
    const partnership = tx.get<{ branch_id: string }>(
      `SELECT rc.branch_id FROM restaurant_campuses rc
       JOIN restaurants r ON r.id = rc.branch_id AND r.is_active = 1
       JOIN campuses c ON c.id = rc.campus_id AND c.is_active = 1
       JOIN pickup_points pp ON pp.id = ? AND pp.campus_id = rc.campus_id AND pp.is_active = 1
       WHERE rc.branch_id = ? AND rc.campus_id = ? AND rc.status = 'ACTIVE'`,
      terms.pointId,
      terms.branchId,
      terms.campusId,
    );
    if (!partnership) throw new CoreError("INVALID_TERMS", "Branch, campus or pickup point is not approved for this drop.");
    const meals = terms.items.map(item => tx.get<MealRecord>(
      "SELECT * FROM meals WHERE id = ? AND branch_id = ? AND is_active = 1",
      item.mealId,
      terms.branchId,
    ));
    if (meals.some(meal => !meal)) throw new CoreError("INVALID_TERMS", "Every proposed meal must be active at the approved branch.");
    const serviceNow = this.serviceClock(tx);
    const dropId = randomUUID();
    const termsVersion = `${proposalId}:${revision}`;
    tx.run(
      `INSERT INTO drops(
        id, branch_id, campus_id, point_id, restaurant_name, point_label, source_proposal_id,
        source_revision, minimum_orders, capacity, cutoff_at_ms, pickup_start_at_ms, pickup_end_at_ms,
        status, version, terms_version, created_at_ms, updated_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', 1, ?, ?, ?)`,
      dropId,
      terms.branchId,
      terms.campusId,
      terms.pointId,
      String(tx.get<{ name: string }>("SELECT name FROM restaurants WHERE id = ?", terms.branchId)!.name),
      String(tx.get<{ label: string }>("SELECT label FROM pickup_points WHERE id = ?", terms.pointId)!.label),
      proposalId,
      revision,
      terms.minimum,
      terms.capacity,
      parseInstant(terms.cutoffAt, "cutoffAt"),
      parseInstant(terms.pickupStartAt, "pickupStartAt"),
      parseInstant(terms.pickupEndAt, "pickupEndAt"),
      termsVersion,
      serviceNow,
      serviceNow,
    );
    terms.items.forEach((item, index) => {
      const meal = meals[index]!;
      if (item.customerPaise < item.settlementPaise + DEFAULT_TAX_PAISE + DEFAULT_SUPPORT_PAISE) {
        throw new CoreError("INVALID_TERMS", "Approved customer price cannot cover the synthetic cost terms.");
      }
      tx.run(
        `INSERT INTO drop_items(
          id, drop_id, meal_id, branch_id, name, portion, dietary, image, regular_total_paise,
          customer_paise, settlement_paise, tax_paise, support_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        randomUUID(),
        dropId,
        item.mealId,
        terms.branchId,
        meal.name,
        item.portion,
        meal.dietary,
        meal.image,
        meal.regular_total_paise,
        item.customerPaise,
        item.settlementPaise,
        DEFAULT_TAX_PAISE,
        DEFAULT_SUPPORT_PAISE,
      );
    });
    this.insertDropEvent(tx, dropId, null, "PUBLISHED", 1, serviceNow);
    return { dropId };
  }

  async withReplay<T>(
    tx: SqliteTransaction,
    actor: AuthorizedSession,
    operation: string,
    key: string,
    fingerprint: string,
    execute: () => Promise<T>,
  ): Promise<T> {
    const existing = tx.get<ReplayRow>(
      `SELECT request_hash, response_json FROM idempotency_keys
       WHERE profile_id = ? AND operation = ? AND request_key = ?`,
      actor.userId,
      operation,
      key,
    );
    if (existing) {
      if (existing.request_hash !== fingerprint) throw new CoreError("KEY_REUSED", "Idempotency key was already used for different request content.");
      return JSON.parse(existing.response_json) as T;
    }
    const result = await execute();
    tx.run(
      `INSERT INTO idempotency_keys(profile_id, operation, request_key, request_hash, response_json, status_code, resource_id, created_at_ms)
       VALUES (?, ?, ?, ?, ?, 200, ?, ?)`,
      actor.userId,
      operation,
      key,
      fingerprint,
      JSON.stringify(result),
      objectResourceId(result),
      Date.now(),
    );
    return result;
  }

  private assertActorInTransaction(tx: SqliteTransaction, actor: AuthorizedSession, requiredRole?: "STUDENT" | "RESTAURANT" | "ADMIN"): void {
    if (requiredRole && actor.role !== requiredRole) {
      throw new CoreError("ACCESS_DENIED", `${requiredRole} role is required.`);
    }
    const now = Date.now();
    const current = tx.get<Row>(
      `SELECT s.profile_id, s.role, s.campus_id, s.branch_id, s.expires_at_ms,
              p.is_active AS profile_active, c.is_active AS campus_active,
              EXISTS(SELECT 1 FROM role_assignments ra
                WHERE ra.profile_id = s.profile_id AND ra.role = s.role
                  AND ra.campus_id = s.campus_id AND ra.branch_id IS s.branch_id
                  AND ra.is_active = 1 AND (ra.expires_at_ms IS NULL OR ra.expires_at_ms > ?)) AS role_active,
              EXISTS(SELECT 1 FROM campus_memberships cm
                WHERE cm.profile_id = s.profile_id AND cm.campus_id = s.campus_id
                  AND cm.status = 'VERIFIED' AND (cm.expires_at_ms IS NULL OR cm.expires_at_ms > ?)) AS membership_verified,
              CASE WHEN s.role = 'RESTAURANT' THEN EXISTS(
                SELECT 1 FROM restaurant_campuses rc
                WHERE rc.branch_id = s.branch_id AND rc.campus_id = s.campus_id AND rc.status = 'ACTIVE'
              ) ELSE 1 END AS partnership_active
       FROM user_sessions s JOIN profiles p ON p.id = s.profile_id
       JOIN campuses c ON c.id = s.campus_id
       WHERE s.token_hash = ? AND s.revoked_at_ms IS NULL AND s.expires_at_ms > ?`,
      now,
      now,
      actor.sessionId,
      now,
    );
    if (!current || !current.profile_active || !current.campus_active || !current.role_active || !current.partnership_active) {
      throw new CoreError("AUTH_REQUIRED", "This demo session is invalid or expired.");
    }
    if (String(current.profile_id) !== actor.userId || String(current.role) !== actor.role
      || String(current.campus_id) !== actor.campusIds[0]
      || (current.branch_id === null ? undefined : String(current.branch_id)) !== actor.branchId) {
      throw new CoreError("AUTH_REQUIRED", "Session scope changed. Create a fresh local demo session.");
    }
    if (actor.role === "STUDENT" && !current.membership_verified) {
      throw new CoreError("ACCESS_DENIED", "Verified campus membership is required.");
    }
  }

  private assertActiveCampusGrant(tx: SqliteTransaction, actor: AuthorizedSession, campusId: Id): void {
    if (!actor.campusIds.includes(campusId)) throw new CoreError("ACCESS_DENIED", "Campus access denied.");
    const granted = tx.get<{ active: number }>(
      `SELECT EXISTS(
        SELECT 1 FROM role_assignments ra JOIN campuses c ON c.id = ra.campus_id AND c.is_active = 1
        WHERE ra.profile_id = ? AND ra.role = ? AND ra.campus_id = ? AND ra.is_active = 1
          AND (ra.expires_at_ms IS NULL OR ra.expires_at_ms > ?)
      ) AS active`,
      actor.userId,
      actor.role,
      campusId,
      Date.now(),
    )?.active;
    if (!granted) throw new CoreError("ACCESS_DENIED", "Active role assignment for this campus is required.");
  }

  private scopesForActor(actor: AuthorizedSession): string[] {
    return [...actor.campusIds];
  }

  private scopedDropRows(tx: SqliteTransaction, actor: AuthorizedSession): DropRow[] {
    if (actor.role === "RESTAURANT") {
      if (!actor.campusIds.length) return [];
      return tx.all<DropRow>(
        `SELECT * FROM drops WHERE branch_id = ? AND campus_id IN (${actor.campusIds.map(() => "?").join(",")})
         ORDER BY cutoff_at_ms, id`,
        actor.branchId!,
        ...actor.campusIds,
      );
    }
    const scopes = this.scopesForActor(actor);
    if (!scopes.length) return [];
    if (actor.role === "ADMIN") scopes.forEach(campusId => this.assertActiveCampusGrant(tx, actor, campusId));
    return tx.all<DropRow>(
      `SELECT * FROM drops WHERE campus_id IN (${scopes.map(() => "?").join(",")}) ORDER BY cutoff_at_ms, id`,
      ...scopes,
    );
  }

  private dropVisibleToActor(drop: Pick<DropRow, "campus_id" | "branch_id">, actor: AuthorizedSession): boolean {
    if (actor.role === "RESTAURANT") return actor.branchId === drop.branch_id && actor.campusIds.includes(drop.campus_id);
    return actor.campusIds.includes(drop.campus_id);
  }

  private requireVisibleDrop(tx: SqliteTransaction, actor: AuthorizedSession, dropId: Id): DropRow {
    const row = tx.get<DropRow>("SELECT * FROM drops WHERE id = ?", dropId);
    if (!row || !this.dropVisibleToActor(row, actor)) throw new CoreError("NOT_FOUND", "Drop not found.");
    if (actor.role === "ADMIN") this.assertActiveCampusGrant(tx, actor, row.campus_id);
    return row;
  }

  private publicDrop(tx: SqliteTransaction, row: DropRow): Drop {
    const items = tx.all<ItemRow>("SELECT * FROM drop_items WHERE drop_id = ? ORDER BY id", row.id).map(item => ({
      id: item.id,
      dropId: item.drop_id,
      mealId: item.meal_id,
      name: item.name,
      portion: item.portion,
      dietary: item.dietary,
      image: item.image,
      regularTotalPaise: item.regular_total_paise,
      dropTotalPaise: item.customer_paise,
    }));
    return {
      id: row.id,
      branchId: row.branch_id,
      restaurant: row.restaurant_name,
      campusId: row.campus_id,
      pointId: row.point_id,
      gate: row.point_label,
      cutoffAt: new Date(row.cutoff_at_ms).toISOString(),
      pickupStartAt: new Date(row.pickup_start_at_ms).toISOString(),
      pickupEndAt: new Date(row.pickup_end_at_ms).toISOString(),
      revisedEta: row.revised_eta_ms === null ? null : new Date(row.revised_eta_ms).toISOString(),
      minimum: row.minimum_orders,
      capacity: row.capacity,
      activeCount: this.activeCount(tx, row.id),
      finalCount: row.final_count,
      status: row.status,
      version: row.version,
      termsVersion: row.terms_version,
      items,
    };
  }

  private publicOrder(tx: SqliteTransaction, row: OrderRow): Order {
    const serviceNow = this.serviceClock(tx);
    const pickupEligible = this.isPickupEligible(tx, row, serviceNow);
    return {
      id: row.id,
      dropId: row.drop_id,
      itemId: row.item_id,
      quoteId: row.quote_id,
      amountPaise: row.amount_paise,
      orderStatus: row.status,
      paymentStatus: row.payment_status,
      version: row.version,
      pickupEligible,
      reservedAt: new Date(row.reserved_at_ms).toISOString(),
      confirmedAt: row.confirmed_at_ms === null ? null : new Date(row.confirmed_at_ms).toISOString(),
    };
  }

  private isPickupEligible(tx: SqliteTransaction, row: OrderRow, serviceNow: number): boolean {
    if (row.status !== "READY" || row.payment_status !== "CAPTURED") return false;
    return Boolean(tx.get<{ eligible: number }>(
      `SELECT EXISTS(
         SELECT 1 FROM drops d JOIN trip_orders assn ON assn.drop_id = d.id
         JOIN delivery_trips trip ON trip.id = assn.trip_id
         WHERE d.id = ? AND assn.order_id = ? AND assn.unassigned_at_ms IS NULL
           AND trip.status = 'ARRIVED' AND d.pickup_start_at_ms <= ? AND ? < d.pickup_end_at_ms
       ) AS eligible`,
      row.drop_id,
      row.id,
      serviceNow,
      serviceNow,
    )?.eligible);
  }

  private pickupEligibleCount(tx: SqliteTransaction, dropId: Id, serviceNow: number): number {
    return tx.get<{ count: number }>(
      `SELECT count(*) AS count FROM orders o JOIN drops d ON d.id = o.drop_id
       JOIN trip_orders assn ON assn.order_id = o.id AND assn.unassigned_at_ms IS NULL
       JOIN delivery_trips trip ON trip.id = assn.trip_id AND trip.status = 'ARRIVED'
       WHERE o.drop_id = ? AND o.status = 'READY' AND o.payment_status = 'CAPTURED'
         AND d.pickup_start_at_ms <= ? AND ? < d.pickup_end_at_ms`,
      dropId,
      serviceNow,
      serviceNow,
    )!.count;
  }

  private tripRows(tx: SqliteTransaction, dropId: Id): TripRow[] {
    return tx.all<TripRow>(
      `SELECT t.*,
              (SELECT count(*) FROM trip_orders assn WHERE assn.trip_id = t.id AND assn.unassigned_at_ms IS NULL) AS assigned_count
       FROM delivery_trips t WHERE t.drop_id = ? ORDER BY t.trip_number`,
      dropId,
    );
  }

  private publicTrip(row: TripRow): DeliveryTrip {
    return {
      id: row.id,
      dropId: row.drop_id,
      tripNumber: row.trip_number,
      capacity: row.capacity,
      assignedCount: Number(row.assigned_count ?? 0),
      status: row.status,
      estimatedCostPaise: row.estimated_cost_paise === null ? null : Number(row.estimated_cost_paise),
      actualCostPaise: row.actual_cost_paise === null ? null : Number(row.actual_cost_paise),
      departedAt: row.departed_at_ms === null ? null : new Date(Number(row.departed_at_ms)).toISOString(),
      arrivedAt: row.arrived_at_ms === null ? null : new Date(Number(row.arrived_at_ms)).toISOString(),
    };
  }

  private pickupSecret(): Buffer {
    const configured = process.env.CAMPUS_DROPS_PICKUP_SECRET;
    if (!configured || Buffer.byteLength(configured, "utf8") < 32) {
      throw new CoreError("UNAVAILABLE", "CAMPUS_DROPS_PICKUP_SECRET must be configured with at least 32 bytes to use pickup credentials.");
    }
    return Buffer.from(configured, "utf8");
  }

  private signPickupCredential(claimId: Id): string {
    const signature = createHmac("sha256", this.pickupSecret()).update(claimId, "utf8").digest("base64url");
    return `${claimId}.${signature}`;
  }

  private verifyPickupCredential(value: string): Id {
    if (typeof value !== "string" || value.length > 128) throw new CoreError("INVALID_CREDENTIAL", "Pickup credential is invalid.");
    const [claimId, signature, extra] = value.split(".");
    if (!claimId || !signature || extra !== undefined || !/^[0-9a-f-]{36}$/i.test(claimId)) {
      throw new CoreError("INVALID_CREDENTIAL", "Pickup credential is invalid.");
    }
    const expected = Buffer.from(createHmac("sha256", this.pickupSecret()).update(claimId, "utf8").digest("base64url"), "utf8");
    const submitted = Buffer.from(signature, "utf8");
    if (expected.length !== submitted.length || !timingSafeEqual(expected, submitted)) {
      throw new CoreError("INVALID_CREDENTIAL", "Pickup credential is invalid.");
    }
    return claimId;
  }

  private requireOrder(tx: SqliteTransaction, orderId: Id): OrderRow {
    const row = tx.get<OrderRow>("SELECT * FROM orders WHERE id = ?", orderId);
    if (!row) throw new CoreError("NOT_FOUND", "Order not found.");
    return row;
  }

  private activeCount(tx: SqliteTransaction, dropId: Id): number {
    return tx.get<{ count: number }>(
      `SELECT count(*) AS count FROM orders WHERE drop_id = ? AND status IN (${ACTIVE_ORDER_STATES})`,
      dropId,
    )!.count;
  }

  private serviceClock(tx: SqliteTransaction): number {
    const row = tx.get<{ service_clock_ms: number }>("SELECT service_clock_ms FROM demo_state WHERE id = 1");
    if (!row) throw new CoreError("UNAVAILABLE", "Demo clock has not been initialized.");
    return row.service_clock_ms;
  }

  private fingerprint(value: unknown): string {
    return createHash("sha256").update(stableJson(value)).digest("hex");
  }

  private captureAuthorisedOrders(tx: SqliteTransaction, dropId: Id, serviceNow: number, newOrderId: Id): void {
    const orders = tx.all<{ id: string }>(
      `SELECT o.id FROM orders o JOIN payment_attempts pa ON pa.order_id = o.id
       WHERE o.drop_id = ? AND o.status = 'RESERVED' AND pa.status = 'AUTHORISED'`,
      dropId,
    );
    for (const order of orders) this.captureOrder(tx, order.id, serviceNow, order.id === newOrderId);
  }

  private captureOrder(tx: SqliteTransaction, orderId: Id, serviceNow: number, newlyCreated = false): void {
    const attempts = tx.all<{ id: string; amount_paise: number }>(
      "SELECT id, amount_paise FROM payment_attempts WHERE order_id = ? AND status = 'AUTHORISED'",
      orderId,
    );
    if (!attempts.length) return;
    const order = this.requireOrder(tx, orderId);
    const drop = this.requireDrop(tx, order.drop_id);
    if (this.options.failCapture?.(drop.id)) throw new CoreError("PAYMENT_FAILED", "Local payment simulation failed; the reservation was rolled back.", true);
    for (const attempt of attempts) {
      tx.run("UPDATE payment_attempts SET status = 'CAPTURED', captured_at_ms = ? WHERE id = ? AND captured_at_ms IS NULL", serviceNow, attempt.id);
      this.insertPaymentEvent(tx, attempt.id, "CAPTURED", attempt.amount_paise, serviceNow);
    }
    tx.run(
      `UPDATE orders SET status = 'CONFIRMED', payment_status = 'CAPTURED',
         confirmed_at_ms = coalesce(confirmed_at_ms, ?), version = version + ?, updated_at_ms = ?
       WHERE id = ?`,
      serviceNow,
      newlyCreated ? 0 : 1,
      serviceNow,
      orderId,
    );
    tx.run(
      `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
       VALUES (?, ?, NULL, 'RESERVED', 'CONFIRMED', 'Minimum reached', ?)`,
      randomUUID(),
      orderId,
      serviceNow,
    );
  }

  private insertPaymentEvent(
    tx: SqliteTransaction,
    attemptId: Id,
    type: "AUTHORISED" | "CAPTURED" | "RELEASED" | "REFUNDED" | "FAILED",
    amountPaise: number,
    serviceNow: number,
  ): void {
    tx.run(
      `INSERT INTO payment_events(id, payment_attempt_id, event_type, amount_paise, event_ref, occurred_at_ms)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(event_ref) DO NOTHING`,
      randomUUID(),
      attemptId,
      type,
      amountPaise,
      `${attemptId}:${type}`,
      serviceNow,
    );
  }

  private insertDropEvent(
    tx: SqliteTransaction,
    dropId: Id,
    actorId: Id | null,
    type: string,
    version: number,
    serviceNow: number,
  ): void {
    tx.run(
      `INSERT INTO drop_events(id, drop_id, actor_profile_id, event_type, version, occurred_at_ms)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(drop_id, version, event_type) DO NOTHING`,
      randomUUID(),
      dropId,
      actorId,
      type,
      version,
      serviceNow,
    );
  }

  private assignPlannedTrip(tx: SqliteTransaction, dropId: Id, count: number, serviceNow: number): void {
    const existing = tx.get<{ id: string }>("SELECT id FROM delivery_trips WHERE drop_id = ? ORDER BY trip_number LIMIT 1", dropId);
    const tripId = existing?.id ?? (dropId === DEMO_ID_MAP.DROP_001 ? DEMO_ID_MAP.TRIP_01 : randomUUID());
    if (!existing) {
      tx.run(
        `INSERT INTO delivery_trips(id, drop_id, trip_number, capacity, status, estimated_cost_paise, created_at_ms)
         VALUES (?, ?, 1, ?, 'PLANNED', ?, ?)`,
        tripId,
        dropId,
        Math.max(1, count),
        dropId === DEMO_ID_MAP.DROP_001 ? 12000 : null,
        serviceNow,
      );
    }
    const orders = tx.all<{ id: string }>(
      `SELECT id FROM orders WHERE drop_id = ? AND status NOT IN ('CANCELLED', 'EXPIRED') ORDER BY reserved_at_ms, id`,
      dropId,
    );
    for (const order of orders) {
      tx.run(
        `INSERT INTO trip_orders(drop_id, trip_id, order_id, assigned_at_ms)
         VALUES (?, ?, ?, ?) ON CONFLICT(trip_id, order_id) DO NOTHING`,
        dropId,
        tripId,
        order.id,
        serviceNow,
      );
    }
  }

  private closeDueDrops(tx: SqliteTransaction, serviceNow: number): Id[] {
    const due = tx.all<DropRow>(
      "SELECT * FROM drops WHERE status IN ('OPEN', 'CONFIRMED') AND cutoff_at_ms <= ? ORDER BY cutoff_at_ms, id",
      serviceNow,
    );
    const closed: Id[] = [];
    for (const drop of due) {
      const count = this.activeCount(tx, drop.id);
      const version = drop.version + 1;
      if (drop.status === "OPEN" && count < drop.minimum_orders) {
        const orders = tx.all<{ id: string; profile_id: string }>(
          `SELECT id, profile_id FROM orders WHERE drop_id = ? AND status = 'RESERVED' AND payment_status = 'AUTHORISED'`,
          drop.id,
        );
        for (const order of orders) {
          const attempts = tx.all<{ id: string; amount_paise: number }>(
            "SELECT id, amount_paise FROM payment_attempts WHERE order_id = ? AND status = 'AUTHORISED'",
            order.id,
          );
          for (const attempt of attempts) {
            tx.run("UPDATE payment_attempts SET status = 'RELEASED', released_at_ms = ? WHERE id = ?", serviceNow, attempt.id);
            this.insertPaymentEvent(tx, attempt.id, "RELEASED", attempt.amount_paise, serviceNow);
          }
          tx.run("UPDATE orders SET status = 'EXPIRED', payment_status = 'RELEASED', version = version + 1, updated_at_ms = ? WHERE id = ?", serviceNow, order.id);
          tx.run(
            `INSERT INTO order_events(id, order_id, actor_profile_id, previous_state, new_state, reason, occurred_at_ms)
             VALUES (?, ?, NULL, 'RESERVED', 'EXPIRED', 'Minimum not reached by cutoff', ?)`,
            randomUUID(),
            order.id,
            serviceNow,
          );
        }
        tx.run("UPDATE drops SET status = 'EXPIRED', version = ?, final_count = 0, updated_at_ms = ? WHERE id = ?", version, serviceNow, drop.id);
        this.insertDropEvent(tx, drop.id, null, "EXPIRED", version, serviceNow);
      } else {
        const openHolds = tx.all<{ id: string }>(
          `SELECT o.id FROM orders o JOIN payment_attempts pa ON pa.order_id = o.id
           WHERE o.drop_id = ? AND o.status = 'RESERVED' AND pa.status = 'AUTHORISED'`,
          drop.id,
        );
        for (const order of openHolds) this.captureOrder(tx, order.id, serviceNow);
        tx.run(
          `UPDATE drops SET status = 'LOCKED', version = ?, confirmed_at_ms = coalesce(confirmed_at_ms, ?),
             locked_at_ms = ?, final_count = ?, updated_at_ms = ? WHERE id = ?`,
          version,
          serviceNow,
          serviceNow,
          count,
          serviceNow,
          drop.id,
        );
        if (!drop.confirmed_at_ms) this.insertDropEvent(tx, drop.id, null, "CONFIRMED", version, serviceNow);
        this.insertDropEvent(tx, drop.id, null, "LOCKED", version, serviceNow);
        this.assignPlannedTrip(tx, drop.id, count, serviceNow);
      }
      closed.push(drop.id);
    }
    return closed;
  }

  private requireDrop(tx: SqliteTransaction, dropId: Id): DropRow {
    const drop = tx.get<DropRow>("SELECT * FROM drops WHERE id = ?", dropId);
    if (!drop) throw new CoreError("NOT_FOUND", "Drop not found.");
    return drop;
  }

  private nullableNumber(value: number | null): number | null {
    return value === null ? null : Number(value);
  }
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function objectResourceId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id === "string") return record.id;
  if (record.order && typeof record.order === "object" && typeof (record.order as Record<string, unknown>).id === "string") {
    return (record.order as Record<string, unknown>).id as string;
  }
  if (record.quoteId && typeof record.quoteId === "string") return record.quoteId;
  return null;
}

function parseInstant(value: string, field: string): number {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new CoreError("INVALID_TERMS", `${field} must be an ISO instant with an offset.`);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new CoreError("INVALID_TERMS", `${field} is invalid.`);
  return parsed;
}

function validatePublishedTerms(terms: PublishedTerms): void {
  if (!terms.branchId || !terms.campusId || !terms.pointId || !Array.isArray(terms.items) || terms.items.length < 1 || terms.items.length > 12) {
    throw new CoreError("INVALID_TERMS", "Published drop requires approved scope and between one and twelve items.");
  }
  if (!Number.isSafeInteger(terms.minimum) || !Number.isSafeInteger(terms.capacity) || terms.minimum < 1 || terms.capacity < terms.minimum || terms.capacity > 500) {
    throw new CoreError("INVALID_TERMS", "Drop minimum and capacity are invalid.");
  }
  const cutoff = parseInstant(terms.cutoffAt, "cutoffAt");
  const pickupStart = parseInstant(terms.pickupStartAt, "pickupStartAt");
  const pickupEnd = parseInstant(terms.pickupEndAt, "pickupEndAt");
  if (!(cutoff < pickupStart && pickupStart < pickupEnd)) throw new CoreError("INVALID_TERMS", "Pickup window must follow the cutoff.");
  if (new Set(terms.items.map(item => item.mealId)).size !== terms.items.length) throw new CoreError("INVALID_TERMS", "A meal can appear only once in a drop.");
  for (const item of terms.items) {
    if (!item.mealId || !item.portion.trim() || !Number.isSafeInteger(item.customerPaise) || !Number.isSafeInteger(item.settlementPaise)
      || item.customerPaise <= 0 || item.settlementPaise < 0) {
      throw new CoreError("INVALID_TERMS", "Published item price or serving is invalid.");
    }
  }
}

function encodeCursor(cursor: { occurredAtMs: number; eventId: string }): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(cursor: string): { occurredAtMs: number; eventId: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
    if (!Number.isSafeInteger(parsed.occurredAtMs) || Number(parsed.occurredAtMs) < 0
      || typeof parsed.eventId !== "string" || parsed.eventId.length < 1 || parsed.eventId.length > 128) {
      throw new Error("invalid cursor");
    }
    return { occurredAtMs: Number(parsed.occurredAtMs), eventId: parsed.eventId };
  } catch {
    throw new CoreError("INVALID_REQUEST", "Activity cursor is invalid.");
  }
}

type SharedCoreServiceGlobal = typeof globalThis & { __campusDropsCoreService?: CampusDropsCore };

export function getCoreService(): CampusDropsCore {
  const processGlobal = globalThis as SharedCoreServiceGlobal;
  processGlobal.__campusDropsCoreService ??= new CampusDropsCore(getCoreDatabase());
  return processGlobal.__campusDropsCoreService;
}
