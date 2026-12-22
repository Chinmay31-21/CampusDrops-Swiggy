import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const root = process.cwd();
const srcRoot = resolve(root, "src");

// Resolve the Next.js `@/` alias, stub `server-only`, and transpile TS parameter properties
// using the already-installed TypeScript compiler so tests run directly on Node 24.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: "data:text/javascript,export {};", shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const candidate = resolve(srcRoot, `${specifier.slice(2)}.ts`);
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !specifier.endsWith(".ts") &&
      !specifier.endsWith(".mts") &&
      !specifier.endsWith(".mjs") &&
      !specifier.endsWith(".js") &&
      context.parentURL?.startsWith("file://")
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file://") && url.endsWith(".ts")) {
      const source = readFileSync(fileURLToPath(url), "utf8");
      const transpiled = ts.transpileModule(source, {
        fileName: fileURLToPath(url),
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      });
      return { format: "module", source: transpiled.outputText, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { DEMO_ID_MAP } = await import("../../fixtures/core/seed.ts");
const { SqliteDatabase } = await import("../../src/server/core/sqlite.mjs");
const { CampusDropsCore } = await import("../../src/server/core/service.ts");
const { isLocalDemoRequest } = await import("../../src/server/core/session.ts");

function createIsolatedEnv() {
  const dir = mkdtempSync(join(tmpdir(), "campus-drops-workflow-"));
  const dbPath = join(dir, "core.sqlite");
  const db = new SqliteDatabase(dbPath);
  const core = new CampusDropsCore(db);
  return {
    dir,
    dbPath,
    db,
    core,
    async cleanup() {
      await db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function authorizeActor(core, alias) {
  const issued = await core.sessions.createDemoSession({ actorAlias: alias });
  const request = new Request("http://localhost:3000/api/v1/core/me", {
    headers: { cookie: `campus_drops_demo_session=${encodeURIComponent(issued.cookieValue)}` },
  });
  return core.sessions.requireSession(request);
}

test("full cross-role workflow: publish, rescue quote, min<cap confirmation, 3rd join, kitchen, dispatch, pickup, unclaimed, and admin reconciliation", async () => {
  const env = createIsolatedEnv();
  const prevSecret = process.env.CAMPUS_DROPS_PICKUP_SECRET;
  process.env.CAMPUS_DROPS_PICKUP_SECRET = randomBytes(32).toString("base64url");

  try {
    const { core, db } = env;
    const student01 = await authorizeActor(core, "STUDENT_01");
    const student02 = await authorizeActor(core, "STUDENT_02");
    const student03 = await authorizeActor(core, "STUDENT_03");
    const student04 = await authorizeActor(core, "STUDENT_04");
    const restaurant = await authorizeActor(core, "RESTAURANT_01");
    const admin = await authorizeActor(core, "ADMIN_01");

    // 1. M3-style approval transaction publishes a drop with min < capacity (2 < 4)
    const terms = {
      branchId: DEMO_ID_MAP.BRANCH_01,
      campusId: DEMO_ID_MAP.CAMPUS_001,
      pointId: DEMO_ID_MAP.GATE_01,
      minimum: 2,
      capacity: 4,
      cutoffAt: "2026-12-21T18:50:00+05:30",
      pickupStartAt: "2026-12-21T20:00:00+05:30",
      pickupEndAt: "2026-12-21T20:15:00+05:30",
      items: [
        {
          mealId: DEMO_ID_MAP.MEAL_001,
          portion: "1 regular bowl",
          customerPaise: 10900,
          settlementPaise: 7800,
        },
        {
          mealId: DEMO_ID_MAP.MEAL_002,
          portion: "2 rolls",
          customerPaise: 9900,
          settlementPaise: 6800,
        },
      ],
    };

    const published = await core.database.transaction(tx =>
      core.publishApprovedDrop(tx, "proposal-workflow-01", 1, terms),
    );
    const replayPublished = await core.database.transaction(tx =>
      core.publishApprovedDrop(tx, "proposal-workflow-01", 1, terms),
    );
    assert.equal(replayPublished.dropId, published.dropId);

    await assert.rejects(
      () => core.database.transaction(tx => core.publishApprovedDrop(tx, "proposal-workflow-01", 2, terms)),
      error => error.code === "STALE_VERSION",
    );

    // Invalid terms rejected: customer price below settlement + tax + support
    await assert.rejects(
      () =>
        core.database.transaction(tx =>
          core.publishApprovedDrop(tx, "proposal-bad-price", 1, {
            ...terms,
            items: [{ ...terms.items[0], customerPaise: 8000, settlementPaise: 7800 }],
          }),
        ),
      error => error.code === "INVALID_TERMS",
    );

    const drop = await core.getDrop(student01, published.dropId);
    const paneerItem = drop.items.find(item => item.mealId === DEMO_ID_MAP.MEAL_001);
    const rollsItem = drop.items.find(item => item.mealId === DEMO_ID_MAP.MEAL_002);
    assert.ok(paneerItem && rollsItem);

    // 2. Comparable Meal Rescue quote clamps expiry to cutoff (5 min away, not 10 min)
    const regQuote = await core.createQuote(
      student01,
      { kind: "REGULAR", mealId: DEMO_ID_MAP.MEAL_001 },
      "wf-reg-s1",
    );
    assert.equal(regQuote.totalPaise, 18200);

    // Portion/meal mismatch must fail
    await assert.rejects(
      () =>
        core.createQuote(
          student01,
          { kind: "DROP", dropId: drop.id, itemId: rollsItem.id, regularQuoteId: regQuote.quoteId },
          "wf-mismatch-s1",
        ),
      error => error.code === "INVALID_TERMS",
    );

    const rescueQuote = await core.createQuote(
      student01,
      { kind: "DROP", dropId: drop.id, itemId: paneerItem.id, regularQuoteId: regQuote.quoteId },
      "wf-drop-s1",
    );
    assert.equal(rescueQuote.comparable, true);
    assert.equal(rescueQuote.savingPaise, 7300);
    assert.ok(rescueQuote.rescueOfferId);
    assert.equal(rescueQuote.expiresAt, new Date("2026-12-21T18:50:00+05:30").toISOString());

    // Student 1 joins: hold 1/2 (OPEN, AUTHORISED)
    const join1 = await core.joinDrop(
      student01,
      drop.id,
      {
        quoteId: rescueQuote.quoteId,
        itemId: paneerItem.id,
        acceptedTermsVersion: rescueQuote.termsVersion,
        rescueOfferId: rescueQuote.rescueOfferId,
      },
      "wf-join-s1",
    );
    assert.equal(join1.drop.status, "OPEN");
    assert.equal(join1.order.orderStatus, "RESERVED");
    assert.equal(join1.order.paymentStatus, "AUTHORISED");
    assert.equal(join1.order.version, 1);

    // Reusing key with different payload fails with KEY_REUSED
    await assert.rejects(
      () =>
        core.joinDrop(
          student01,
          drop.id,
          { quoteId: rescueQuote.quoteId, itemId: rollsItem.id, acceptedTermsVersion: rescueQuote.termsVersion },
          "wf-join-s1",
        ),
      error => error.code === "KEY_REUSED",
    );

    // Above-budget rejection
    await core.updateBudget(student04, 10000, 1);
    const quote4 = await core.createQuote(
      student04,
      { kind: "DROP", dropId: drop.id, itemId: paneerItem.id },
      "wf-drop-s4",
    );
    await assert.rejects(
      () =>
        core.joinDrop(
          student04,
          drop.id,
          { quoteId: quote4.quoteId, itemId: paneerItem.id, acceptedTermsVersion: quote4.termsVersion },
          "wf-join-s4",
        ),
      error => error.code === "ABOVE_BUDGET",
    );

    // Student 2 joins: hits minimum (2 < 4) -> CONFIRMED while still accepting
    const quote2 = await core.createQuote(
      student02,
      { kind: "DROP", dropId: drop.id, itemId: paneerItem.id },
      "wf-drop-s2",
    );
    const join2 = await core.joinDrop(
      student02,
      drop.id,
      { quoteId: quote2.quoteId, itemId: paneerItem.id, acceptedTermsVersion: quote2.termsVersion },
      "wf-join-s2",
    );
    assert.equal(join2.drop.status, "CONFIRMED");
    assert.equal(join2.drop.activeCount, 2);
    assert.equal(join2.drop.finalCount, null);
    assert.equal(join2.order.paymentStatus, "CAPTURED");
    assert.equal(join2.order.version, 1);

    // Restaurant cannot start preparing before cutoff/lock
    await assert.rejects(
      () => core.transitionRestaurantDrop(restaurant, drop.id, { action: "START_PREPARING", expectedVersion: join2.drop.version }, "wf-premature-prep"),
      error => error.code === "INVALID_TRANSITION",
    );

    // Student 3 joins while CONFIRMED (analogous to 11th join): captures only ₹109 more, NO second CONFIRMED event, version stays 1
    const quote3 = await core.createQuote(
      student03,
      { kind: "DROP", dropId: drop.id, itemId: paneerItem.id },
      "wf-drop-s3",
    );
    const join3 = await core.joinDrop(
      student03,
      drop.id,
      { quoteId: quote3.quoteId, itemId: paneerItem.id, acceptedTermsVersion: quote3.termsVersion },
      "wf-join-s3",
    );
    assert.equal(join3.drop.status, "CONFIRMED");
    assert.equal(join3.drop.activeCount, 3);
    assert.equal(join3.order.paymentStatus, "CAPTURED");
    assert.equal(join3.order.version, 1);

    const confirmedEvents = db.db.prepare(
      "SELECT count(*) AS count FROM drop_events WHERE drop_id = ? AND event_type = 'CONFIRMED'",
    ).get(drop.id);
    assert.equal(confirmedEvents.count, 1);

    // Student cannot read staff drop or financial facts; restaurant cannot read admin financial facts
    await assert.rejects(() => core.getStaffDrop(student01, drop.id), error => error.code === "ACCESS_DENIED");
    await assert.rejects(() => core.database.read(tx => core.readFinancialFacts(tx, restaurant, drop.id)), error => error.code === "ACCESS_DENIED");
    await assert.rejects(() => core.database.read(tx => core.readActivity(tx, student01, DEMO_ID_MAP.CAMPUS_001)), error => error.code === "ACCESS_DENIED");

    // 3. Advance clock to cutoff (18:50 IST): drop locks at 3 and rejects further joins
    const atCutoff = await core.advanceDemoClock(admin, { targetAt: "2026-12-21T18:50:00+05:30", expectedVersion: 1 });
    assert.ok(atCutoff.closedDropIds.includes(drop.id));

    await assert.rejects(
      () => core.createQuote(student04, { kind: "DROP", dropId: drop.id, itemId: rollsItem.id }, "wf-late-quote"),
      error => error.code === "CLOSED",
    );

    // Backwards clock move rejected
    await assert.rejects(
      () => core.advanceDemoClock(admin, { targetAt: "2026-12-21T18:45:00+05:30", expectedVersion: atCutoff.version }),
      error => error.code === "INVALID_TERMS",
    );

    const lockedKitchen = (await core.listKitchen(restaurant)).find(record => record.drop.id === drop.id);
    assert.ok(lockedKitchen);
    assert.equal(lockedKitchen.drop.status, "LOCKED");
    assert.equal(lockedKitchen.drop.finalCount, 3);
    assert.equal(lockedKitchen.confirmedCount, 3);
    assert.equal(lockedKitchen.estimatedSettlementPaise, 23400);
    assert.equal(lockedKitchen.trips.length, 1);
    const trip = lockedKitchen.trips[0];

    // 4. Kitchen prepares and marks ready
    await assert.rejects(
      () => core.transitionRestaurantDrop(student01, drop.id, { action: "START_PREPARING", expectedVersion: lockedKitchen.drop.version }, "wf-student-prep"),
      error => error.code === "ACCESS_DENIED",
    );
    const prep = await core.transitionRestaurantDrop(restaurant, drop.id, { action: "START_PREPARING", expectedVersion: lockedKitchen.drop.version }, "wf-prep");
    assert.equal(prep.drop.status, "PREPARING");
    assert.equal(prep.updatedOrderCount, 3);

    const ready = await core.transitionRestaurantDrop(restaurant, drop.id, { action: "MARK_READY", expectedVersion: prep.drop.version }, "wf-ready");
    assert.equal(ready.drop.status, "READY");
    assert.equal(ready.updatedOrderCount, 3);

    // Restaurant cannot dispatch trips
    await assert.rejects(
      () => core.dispatchTrip(restaurant, trip.id, { expectedDropVersion: ready.drop.version }, "wf-rest-dispatch"),
      error => error.code === "ACCESS_DENIED",
    );

    // 5. Admin dispatches and records arrival with actual cost
    const dispatched = await core.dispatchTrip(admin, trip.id, { expectedDropVersion: ready.drop.version }, "wf-dispatch");
    assert.equal(dispatched.drop.status, "HANDED_OVER");
    assert.equal(dispatched.trip.status, "DEPARTED");

    await assert.rejects(
      () => core.issuePickupCredential(student01, join1.order.id, "wf-cred-early"),
      error => error.code === "NOT_READY",
    );

    const arrived = await core.arriveTrip(admin, trip.id, { expectedDropVersion: dispatched.drop.version, actualCostPaise: 13000 }, "wf-arrive");
    assert.equal(arrived.trip.status, "ARRIVED");
    assert.equal(arrived.pickupEligibleCount, 0); // pickup starts at 20:00 IST

    // Open pickup window (20:05 IST)
    await core.advanceDemoClock(admin, { targetAt: "2026-12-21T20:05:00+05:30", expectedVersion: atCutoff.version });
    const cred1 = await core.issuePickupCredential(student01, join1.order.id, "wf-cred-s1");
    const cred1Replay = await core.issuePickupCredential(student01, join1.order.id, "wf-cred-s1");
    assert.equal(cred1Replay.credential, cred1.credential);
    await assert.rejects(
      () => core.issuePickupCredential(student02, join1.order.id, "wf-cred-wrong-owner"),
      error => error.code === "NOT_FOUND",
    );

    const redeemed = await core.redeemPickup(admin, { credential: cred1.credential }, "wf-redeem-s1");
    assert.equal(redeemed.order.orderStatus, "COLLECTED");
    assert.equal(redeemed.drop.status, "HANDED_OVER");

    // Verify collected_at_ms bug fix
    const collectedRow = db.db.prepare("SELECT collected_at_ms FROM orders WHERE id = ?").get(join1.order.id);
    assert.equal(collectedRow.collected_at_ms, Date.parse("2026-12-21T20:05:00+05:30"));

    // Replay with different key rejected
    await assert.rejects(
      () => core.redeemPickup(admin, { credential: cred1.credential }, "wf-redeem-s1-dup"),
      error => error.code === "CREDENTIAL_USED",
    );

    // 6. Close pickup window (20:15 IST) and mark remaining 2 meals UNCLAIMED
    const cred2 = await core.issuePickupCredential(student02, join2.order.id, "wf-cred-s2");
    await core.advanceDemoClock(admin, { targetAt: "2026-12-21T20:15:00+05:30", expectedVersion: atCutoff.version + 1 });
    await assert.rejects(
      () => core.redeemPickup(admin, { credential: cred2.credential }, "wf-redeem-expired"),
      error => error.code === "CREDENTIAL_EXPIRED",
    );
    const closed = await core.closeUnclaimed(admin, drop.id, { expectedVersion: redeemed.drop.version }, "wf-close-unclaimed");
    assert.equal(closed.drop.status, "CLOSED_WITH_UNCLAIMED");
    assert.equal(closed.unclaimedOrderIds.length, 2);

    // 7. Admin financial facts and activity pagination reconcile cleanly
    const facts = await core.database.read(tx => core.readFinancialFacts(tx, admin, drop.id));
    assert.deepEqual(
      {
        source: facts.source,
        capturedCount: facts.capturedCount,
        collectedCount: facts.collectedCount,
        heldPaise: facts.heldPaise,
        grossPaise: facts.grossPaise,
        refundPaise: facts.refundPaise,
        settlementPaise: facts.settlementPaise,
        taxPaise: facts.taxPaise,
        supportPaise: facts.supportPaise,
        completeCosts: facts.completeCosts,
        provisional: facts.provisional,
        contributionPaise: facts.contributionPaise,
        actualTripPaise: facts.trips[0]?.actualPaise,
      },
      {
        source: "SIMULATED",
        capturedCount: 3,
        collectedCount: 1,
        heldPaise: 0,
        grossPaise: 32700,
        refundPaise: 0,
        settlementPaise: 23400,
        taxPaise: 1500,
        supportPaise: 1200,
        completeCosts: true,
        provisional: false,
        contributionPaise: -6400,
        actualTripPaise: 13000,
      },
    );

    const activity = await core.database.read(tx => core.readActivity(tx, admin, DEMO_ID_MAP.CAMPUS_001));
    const eventTypes = new Set(activity.events.filter(event => event.dropId === drop.id).map(event => event.type));
    for (const expected of ["PUBLISHED", "CONFIRMED", "LOCKED", "PREPARING", "READY", "HANDED_OVER", "TRIP_ARRIVED", "PICKUP_REDEEMED", "CLOSED_WITH_UNCLAIMED"]) {
      assert.equal(eventTypes.has(expected), true, `Missing activity event ${expected}`);
    }
  } finally {
    if (prevSecret === undefined) delete process.env.CAMPUS_DROPS_PICKUP_SECRET;
    else process.env.CAMPUS_DROPS_PICKUP_SECRET = prevSecret;
    await env.cleanup();
  }
});

test("DROP_001 tenth join emits both CONFIRMED and LOCKED drop events when min equals capacity", async () => {
  const env = createIsolatedEnv();
  try {
    const { core, db } = env;
    const student10 = await authorizeActor(core, "STUDENT_10");
    const quote = await core.createQuote(
      student10,
      { kind: "DROP", dropId: DEMO_ID_MAP.DROP_001, itemId: DEMO_ID_MAP.ITEM_001 },
      "drop001-tenth-quote",
    );
    const joined = await core.joinDrop(
      student10,
      DEMO_ID_MAP.DROP_001,
      { quoteId: quote.quoteId, itemId: DEMO_ID_MAP.ITEM_001, acceptedTermsVersion: quote.termsVersion },
      "drop001-tenth-join",
    );
    assert.equal(joined.drop.status, "LOCKED");
    assert.equal(joined.drop.activeCount, 10);
    assert.equal(joined.drop.finalCount, 10);
    assert.equal(joined.order.id, DEMO_ID_MAP.ORDER_10);

    const events = db.db.prepare(
      "SELECT event_type FROM drop_events WHERE drop_id = ? ORDER BY version, event_type",
    ).all(DEMO_ID_MAP.DROP_001).map(row => row.event_type);
    assert.equal(events.includes("CONFIRMED"), true);
    assert.equal(events.includes("LOCKED"), true);
  } finally {
    await env.cleanup();
  }
});

test("failCapture rolls back batch confirmation atomically without consuming the idempotency key", async () => {
  const env = createIsolatedEnv();
  try {
    let shouldFail = true;
    const guardedCore = new CampusDropsCore(env.db, { failCapture: id => shouldFail && id === DEMO_ID_MAP.DROP_001 });
    const student10 = await authorizeActor(guardedCore, "STUDENT_10");

    const quote = await guardedCore.createQuote(
      student10,
      { kind: "DROP", dropId: DEMO_ID_MAP.DROP_001, itemId: DEMO_ID_MAP.ITEM_001 },
      "fail-capture-quote",
    );
    await assert.rejects(
      () =>
        guardedCore.joinDrop(
          student10,
          DEMO_ID_MAP.DROP_001,
          { quoteId: quote.quoteId, itemId: DEMO_ID_MAP.ITEM_001, acceptedTermsVersion: quote.termsVersion },
          "fail-capture-join",
        ),
      error => error.code === "PAYMENT_FAILED" && error.retryable === true,
    );

    const afterFailure = env.db.db.prepare(
      `SELECT d.status,
              (SELECT count(*) FROM orders o WHERE o.drop_id = d.id AND o.status = 'RESERVED') AS reserved,
              (SELECT count(*) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
               WHERE o.drop_id = d.id AND pa.captured_at_ms IS NOT NULL) AS captured
       FROM drops d WHERE d.id = ?`,
    ).get(DEMO_ID_MAP.DROP_001);
    assert.deepEqual({ status: afterFailure.status, reserved: afterFailure.reserved, captured: afterFailure.captured }, { status: "OPEN", reserved: 9, captured: 0 });

    // Retry with the exact same idempotency key succeeds once the simulated outage clears
    shouldFail = false;
    const retried = await guardedCore.joinDrop(
      student10,
      DEMO_ID_MAP.DROP_001,
      { quoteId: quote.quoteId, itemId: DEMO_ID_MAP.ITEM_001, acceptedTermsVersion: quote.termsVersion },
      "fail-capture-join",
    );
    assert.equal(retried.drop.status, "LOCKED");
    assert.equal(retried.order.paymentStatus, "CAPTURED");
  } finally {
    await env.cleanup();
  }
});

test("isLocalDemoRequest enforces ENABLE_DEMO_SESSIONS=1, loopback host, and same-origin", () => {
  const prev = process.env.ENABLE_DEMO_SESSIONS;
  try {
    delete process.env.ENABLE_DEMO_SESSIONS;
    assert.equal(isLocalDemoRequest(new Request("http://localhost:3000/api/v1/core/demo/advance")), false);

    process.env.ENABLE_DEMO_SESSIONS = "1";
    assert.equal(isLocalDemoRequest(new Request("http://localhost:3000/api/v1/core/demo/advance", { headers: { origin: "http://localhost:3000" } })), true);
    assert.equal(isLocalDemoRequest(new Request("http://127.0.0.1:3000/api/v1/core/demo/advance")), true);
    assert.equal(isLocalDemoRequest(new Request("https://example.com/api/v1/core/demo/advance")), false);
    assert.equal(isLocalDemoRequest(new Request("http://localhost:3000/api/v1/core/demo/advance", { headers: { origin: "http://evil.invalid" } })), false);
  } finally {
    if (prev === undefined) delete process.env.ENABLE_DEMO_SESSIONS;
    else process.env.ENABLE_DEMO_SESSIONS = prev;
  }
});

test("arriveTrip accepts null actualCostPaise and marks financial contribution provisional", async () => {
  const env = createIsolatedEnv();
  try {
    const { core } = env;
    const student10 = await authorizeActor(core, "STUDENT_10");
    const restaurant = await authorizeActor(core, "RESTAURANT_01");
    const admin = await authorizeActor(core, "ADMIN_01");

    const quote = await core.createQuote(
      student10,
      { kind: "DROP", dropId: DEMO_ID_MAP.DROP_001, itemId: DEMO_ID_MAP.ITEM_001 },
      "null-cost-quote",
    );
    const joined = await core.joinDrop(
      student10,
      DEMO_ID_MAP.DROP_001,
      { quoteId: quote.quoteId, itemId: DEMO_ID_MAP.ITEM_001, acceptedTermsVersion: quote.termsVersion },
      "null-cost-join",
    );
    const prep = await core.transitionRestaurantDrop(restaurant, DEMO_ID_MAP.DROP_001, { action: "START_PREPARING", expectedVersion: joined.drop.version }, "null-cost-prep");
    const ready = await core.transitionRestaurantDrop(restaurant, DEMO_ID_MAP.DROP_001, { action: "MARK_READY", expectedVersion: prep.drop.version }, "null-cost-ready");
    const dispatched = await core.dispatchTrip(admin, DEMO_ID_MAP.TRIP_01, { expectedDropVersion: ready.drop.version }, "null-cost-dispatch");
    const arrived = await core.arriveTrip(admin, DEMO_ID_MAP.TRIP_01, { expectedDropVersion: dispatched.drop.version, actualCostPaise: null }, "null-cost-arrive");

    assert.equal(arrived.trip.status, "ARRIVED");
    assert.equal(arrived.trip.actualCostPaise, null);

    const facts = await core.database.read(tx => core.readFinancialFacts(tx, admin, DEMO_ID_MAP.DROP_001));
    assert.equal(facts.completeCosts, false);
    assert.equal(facts.provisional, true);
    assert.equal(facts.contributionPaise, null);
    assert.equal(facts.trips[0]?.actualPaise, null);
    assert.equal(facts.taxPaise, 5000);
    assert.equal(facts.supportPaise, 4000);
  } finally {
    await env.cleanup();
  }
});
