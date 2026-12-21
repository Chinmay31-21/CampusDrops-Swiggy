import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { DEMO_ID_MAP } from "../../fixtures/core/seed.ts";

const root = process.cwd();
const dbDirectory = mkdtempSync(join(tmpdir(), "campus-drops-m2-"));
const dbPath = join(dbDirectory, "core.sqlite");
const nextBin = join(root, "node_modules/next/dist/bin/next");
const baseEnv = {
  ...process.env,
  ENABLE_DEMO_SESSIONS: "1",
  CAMPUS_DROPS_DB_PATH: dbPath,
  NEXT_TELEMETRY_DISABLED: "1",
};
const servers = [];

try {
  await setupDatabase();
  const seeded = inspectDatabase();
  assert.deepEqual(seeded, { status: "OPEN", version: 9, minimum: 10, capacity: 10, active: 9, held: 98100, captured: 0 });
  report("persistent seed", seeded);

  const first = await startServer();
  const second = await startServer();

  const unauthenticated = await request(first.base, "/api/v1/core/me");
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.body.error.code, "AUTH_REQUIRED");
  const invalidCookie = await request(first.base, "/api/v1/core/me", { cookie: "campus_drops_demo_session=not-a-real-token" });
  assert.equal(invalidCookie.status, 401);
  const crossOrigin = await request(first.base, "/api/v1/core/demo/session", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://example.invalid" },
    body: JSON.stringify({ actorAlias: "STUDENT_10" }),
  });
  assert.equal(crossOrigin.status, 404);
  report("invalid and cross-origin sessions", { unauthenticated: unauthenticated.status, invalidCookie: invalidCookie.status, crossOrigin: crossOrigin.status });

  const student10 = await createSession(first.base, "STUDENT_10");
  const student09 = await createSession(first.base, "STUDENT_09");
  const restaurant = await createSession(first.base, "RESTAURANT_01");
  const admin = await createSession(first.base, "ADMIN_01");
  assert.match(student10.setCookie, /HttpOnly/i);
  assert.match(student10.setCookie, /SameSite=Lax/i);

  const me = await request(first.base, "/api/v1/core/me", { cookie: student10.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.role, "STUDENT");
  const budget = await request(first.base, "/api/v1/core/me/budget", {
    method: "PATCH",
    cookie: student10.cookie,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ budgetPaise: 11000, expectedVersion: 1 }),
  });
  assert.equal(budget.status, 200);
  const wrongRoleBudget = await request(first.base, "/api/v1/core/me/budget", {
    method: "PATCH",
    cookie: restaurant.cookie,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ budgetPaise: 11000, expectedVersion: 1 }),
  });
  assert.equal(wrongRoleBudget.status, 403);
  const menu = await request(first.base, "/api/v1/core/menu", { cookie: student10.cookie });
  assert.equal(menu.status, 200);
  assert.equal(menu.body.data.length, 3);
  const drops = await request(first.base, "/api/v1/core/drops", { cookie: student10.cookie });
  assert.equal(drops.status, 200);
  assert.equal(drops.body.data.find(drop => drop.id === DEMO_ID_MAP.DROP_001).activeCount, 9);
  const oneDrop = await request(first.base, `/api/v1/core/drops/${DEMO_ID_MAP.DROP_001}`, { cookie: student10.cookie });
  assert.equal(oneDrop.status, 200);
  assert.equal(oneDrop.body.data.activeCount, 9);
  assert.equal(drops.body.data.some(drop => drop.id === "foreign-campus-drop"), false);
  const wrongCampus = await request(first.base, "/api/v1/core/drops/foreign-campus-drop", { cookie: student10.cookie });
  assert.equal(wrongCampus.status, 404);
  const wrongOwnerOrder = await request(first.base, `/api/v1/core/orders/${DEMO_ID_MAP.ORDER_01}`, { cookie: student10.cookie });
  assert.equal(wrongOwnerOrder.status, 404);
  const restaurantBefore = await request(first.base, "/api/v1/core/kitchen", { cookie: restaurant.cookie });
  assert.equal(restaurantBefore.status, 200);
  const kitchenSeed = restaurantBefore.body.data.find(record => record.drop.id === DEMO_ID_MAP.DROP_001);
  assert.equal(kitchenSeed.drop.activeCount, 9);
  assert.equal(kitchenSeed.estimatedSettlementPaise, 70200);
  const adminBefore = await request(first.base, "/api/v1/core/drops", { cookie: admin.cookie });
  assert.equal(adminBefore.status, 200);
  assert.equal(adminBefore.body.data.find(drop => drop.id === DEMO_ID_MAP.DROP_001).activeCount, 9);
  report("scoped reads", { me: me.status, budget: budget.status, wrongRoleBudget: wrongRoleBudget.status, menu: menu.status, drops: drops.status, oneDrop: oneDrop.status, wrongCampus: wrongCampus.status, restaurantActive: kitchenSeed.drop.activeCount, adminActive: 9 });

  const raceDropId = "test-race-drop";
  const raceItemId = "test-race-item";
  const quote09 = await createDropQuote(first.base, student09.cookie, raceDropId, raceItemId, "race-quote-student09");
  const quote10Race = await createDropQuote(first.base, student10.cookie, raceDropId, raceItemId, "race-quote-student10");
  const raceBody09 = { quoteId: quote09.quoteId, itemId: raceItemId, acceptedTermsVersion: quote09.termsVersion };
  const raceBody10 = { quoteId: quote10Race.quoteId, itemId: raceItemId, acceptedTermsVersion: quote10Race.termsVersion };
  const raceResults = await Promise.all([
    request(first.base, `/api/v1/core/drops/${raceDropId}/join`, {
      method: "POST", cookie: student09.cookie, headers: { "content-type": "application/json", "idempotency-key": "race-student-09" }, body: JSON.stringify(raceBody09),
    }),
    request(second.base, `/api/v1/core/drops/${raceDropId}/join`, {
      method: "POST", cookie: student10.cookie, headers: { "content-type": "application/json", "idempotency-key": "race-student-10" }, body: JSON.stringify(raceBody10),
    }),
  ]);
  assert.deepEqual(raceResults.map(result => result.status).sort((a, b) => a - b), [200, 409]);
  const raceDb = inspectDrop(raceDropId);
  assert.equal(raceDb.status, "LOCKED");
  assert.equal(raceDb.active, 9);
  assert.equal(raceDb.captured, 98100);
  report("two-process final-seat race", { httpStatuses: raceResults.map(result => result.status), ...raceDb });

  const mainQuote = await createDropQuote(first.base, student10.cookie, DEMO_ID_MAP.DROP_001, DEMO_ID_MAP.ITEM_001, "quote-student10-drop001");
  assert.equal(mainQuote.totalPaise, 10900);
  const joinBody = { quoteId: mainQuote.quoteId, itemId: DEMO_ID_MAP.ITEM_001, acceptedTermsVersion: mainQuote.termsVersion };
  const joined = await request(first.base, `/api/v1/core/drops/${DEMO_ID_MAP.DROP_001}/join`, {
    method: "POST",
    cookie: student10.cookie,
    headers: { "content-type": "application/json", "idempotency-key": "student10-drop001-join-v1" },
    body: JSON.stringify(joinBody),
  });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.data.order.id, DEMO_ID_MAP.ORDER_10);
  assert.equal(joined.body.data.order.paymentStatus, "CAPTURED");
  assert.equal(joined.body.data.drop.status, "LOCKED");
  assert.equal(joined.body.data.drop.activeCount, 10);
  assert.equal(joined.body.data.drop.finalCount, 10);
  const duplicate = await request(second.base, `/api/v1/core/drops/${DEMO_ID_MAP.DROP_001}/join`, {
    method: "POST",
    cookie: student10.cookie,
    headers: { "content-type": "application/json", "idempotency-key": "student10-drop001-join-v1" },
    body: JSON.stringify(joinBody),
  });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.data.order.id, joined.body.data.order.id);
  const finalDb = inspectDatabase();
  assert.deepEqual(finalDb, { status: "LOCKED", version: 10, minimum: 10, capacity: 10, active: 10, held: 0, captured: 109000 });
  assert.equal(captureEventEvidence().captureEventCount, 10);
  assert.equal(captureEventEvidence().captureEventPaise, 109000);
  const financials = financialEvidence();
  assert.deepEqual(financials, { active: 10, heldPaise: 0, capturedCount: 10, grossPaise: 109000, settlementPaise: 78000, taxPaise: 5000, supportPaise: 4000 });
  const ownOrders = await request(first.base, "/api/v1/core/orders", { cookie: student10.cookie });
  assert.equal(ownOrders.status, 200);
  assert.equal(ownOrders.body.data.filter(order => order.dropId === DEMO_ID_MAP.DROP_001).length, 1);
  const ownOrder = await request(first.base, `/api/v1/core/orders/${DEMO_ID_MAP.ORDER_10}`, { cookie: student10.cookie });
  assert.equal(ownOrder.status, 200);
  const restaurantAfter = await request(second.base, "/api/v1/core/kitchen", { cookie: restaurant.cookie });
  assert.equal(restaurantAfter.status, 200);
  const kitchenFinal = restaurantAfter.body.data.find(record => record.drop.id === DEMO_ID_MAP.DROP_001);
  assert.equal(kitchenFinal.drop.status, "LOCKED");
  assert.equal(kitchenFinal.drop.activeCount, 10);
  assert.equal(kitchenFinal.quantities.find(item => item.itemId === DEMO_ID_MAP.ITEM_001).count, 10);
  const adminAfter = await request(first.base, "/api/v1/core/drops", { cookie: admin.cookie });
  assert.equal(adminAfter.body.data.find(drop => drop.id === DEMO_ID_MAP.DROP_001).activeCount, 10);
  assert.equal(adminAfter.body.data.find(drop => drop.id === DEMO_ID_MAP.DROP_001).status, "LOCKED");
  report("tenth reservation and replay", {
    http: joined.status,
    duplicate: duplicate.status,
    quoteResponse: mainQuote,
    joinedHttpResponse: joined.body,
    orderId: joined.body.data.order.id,
    status: finalDb.status,
    active: finalDb.active,
    capturedPaise: finalDb.captured,
    captureEvents: captureEventEvidence().captureEventCount,
    databaseFinancialFacts: financials,
    restaurantCount: kitchenFinal.drop.activeCount,
    adminCount: 10,
  });

  const cancelQuote = await createDropQuote(first.base, student10.cookie, "test-cancel-drop", "test-cancel-item", "quote-cancel");
  const cancelJoinBody = { quoteId: cancelQuote.quoteId, itemId: "test-cancel-item", acceptedTermsVersion: cancelQuote.termsVersion };
  const cancelJoin = await request(first.base, "/api/v1/core/drops/test-cancel-drop/join", {
    method: "POST", cookie: student10.cookie, headers: { "content-type": "application/json", "idempotency-key": "join-cancel-test" }, body: JSON.stringify(cancelJoinBody),
  });
  assert.equal(cancelJoin.status, 200);
  const cancelled = await request(first.base, `/api/v1/core/orders/${cancelJoin.body.data.order.id}/cancel`, {
    method: "POST", cookie: student10.cookie, headers: { "content-type": "application/json", "idempotency-key": "cancel-test-v1" },
    body: JSON.stringify({ expectedVersion: 1, reason: "Changed my mind" }),
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.orderStatus, "CANCELLED");
  assert.equal(cancelled.body.data.paymentStatus, "RELEASED");
  report("cancellation release", { http: cancelled.status, orderStatus: cancelled.body.data.orderStatus, paymentStatus: cancelled.body.data.paymentStatus });

  const advanced = await request(first.base, "/api/v1/core/demo/advance", {
    method: "POST", cookie: admin.cookie, headers: { "content-type": "application/json" },
    body: JSON.stringify({ targetAt: "2026-12-21T19:30:00+05:30", expectedVersion: 1 }),
  });
  assert.equal(advanced.status, 200);
  assert.ok(advanced.body.data.closedDropIds.includes("test-expire-drop"));
  const expiredDb = inspectDrop("test-expire-drop");
  assert.equal(expiredDb.status, "EXPIRED");
  assert.equal(expiredDb.active, 0);
  assert.equal(expiredDb.released, 87200);
  report("cutoff expiry", { http: advanced.status, status: expiredDb.status, releasedPaise: expiredDb.released });

  await stopServer(second);
  await stopServer(first);
  const restarted = await startServer();
  const afterRestart = await request(restarted.base, `/api/v1/core/orders/${DEMO_ID_MAP.ORDER_10}`, { cookie: student10.cookie });
  assert.equal(afterRestart.status, 200);
  assert.equal(afterRestart.body.data.id, DEMO_ID_MAP.ORDER_10);
  assert.equal(afterRestart.body.data.paymentStatus, "CAPTURED");
  const restartedRestaurant = await createSession(restarted.base, "RESTAURANT_01");
  const persistedKitchen = await request(restarted.base, "/api/v1/core/kitchen", { cookie: restartedRestaurant.cookie });
  assert.equal(persistedKitchen.body.data.find(record => record.drop.id === DEMO_ID_MAP.DROP_001).drop.status, "LOCKED");
  report("server restart persistence", { order: afterRestart.body.data.id, paymentStatus: afterRestart.body.data.paymentStatus, restaurantStatus: "LOCKED" });

  await stopServer(restarted);
  process.stdout.write(`HTTP ACCEPTANCE PASSED; sqlite=${dbPath}\n`);
} catch (error) {
  for (const server of servers) await stopServer(server).catch(() => {});
  throw error;
}

async function setupDatabase() {
  const { SqliteDatabase } = await import("../../src/server/core/sqlite.mjs");
  const database = new SqliteDatabase(dbPath);
  const db = database.db;
  const now = Date.parse("2026-12-21T18:45:00+05:30");
  const cutoff = Date.parse("2026-12-21T19:30:00+05:30");
  const pickupStart = Date.parse("2026-12-21T20:00:00+05:30");
  const pickupEnd = Date.parse("2026-12-21T20:15:00+05:30");

  addDrop(db, { id: "test-race-drop", itemId: "test-race-item", minimum: 9, capacity: 9, version: 8, cutoff, pickupStart, pickupEnd, now });
  addDrop(db, { id: "test-expire-drop", itemId: "test-expire-item", minimum: 10, capacity: 10, version: 8,
    cutoff: Date.parse("2026-12-21T19:29:00+05:30"), pickupStart, pickupEnd, now });
  addDrop(db, { id: "test-cancel-drop", itemId: "test-cancel-item", minimum: 10, capacity: 10, version: 1, cutoff, pickupStart, pickupEnd, now });
  for (const [dropId, itemId, studentLimit, amount] of [["test-race-drop", "test-race-item", 8, 10900], ["test-expire-drop", "test-expire-item", 8, 10900]]) {
    for (let index = 1; index <= studentLimit; index += 1) addHold(db, { dropId, itemId, index, amount, now });
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO campuses(id, name, city, timezone) VALUES ('foreign-campus', 'Foreign Campus', 'Bengaluru', 'Asia/Kolkata')").run();
    db.prepare("INSERT INTO restaurants(id, name, location_label) VALUES ('foreign-branch', 'Foreign Kitchen', 'Foreign Campus')").run();
    db.prepare("INSERT INTO restaurant_campuses(id, branch_id, campus_id, status, lead_time_minutes) VALUES ('foreign-partnership', 'foreign-branch', 'foreign-campus', 'ACTIVE', 20)").run();
    db.prepare("INSERT INTO pickup_points(id, campus_id, label, instructions) VALUES ('foreign-gate', 'foreign-campus', 'Foreign Gate', 'Test only')").run();
    db.prepare("INSERT INTO meals(id, branch_id, name, description, portion, dietary, image, regular_total_paise) VALUES ('foreign-meal', 'foreign-branch', 'Foreign Meal', 'test', '1 bowl', 'VEG', '/meals/paneer.webp', 18000)").run();
    db.prepare(`INSERT INTO drops(id, branch_id, campus_id, point_id, restaurant_name, point_label,
      minimum_orders, capacity, cutoff_at_ms, pickup_start_at_ms, pickup_end_at_ms,
      status, version, terms_version, created_at_ms, updated_at_ms)
      VALUES ('foreign-campus-drop', 'foreign-branch', 'foreign-campus', 'foreign-gate', 'Foreign Kitchen', 'Foreign Gate',
      1, 2, ?, ?, ?, 'OPEN', 1, 'T1', ?, ?)` ).run(cutoff, pickupStart, pickupEnd, now, now);
    db.prepare(`INSERT INTO drop_items(id, drop_id, meal_id, branch_id, name, portion, dietary, image,
      regular_total_paise, customer_paise, settlement_paise, tax_paise, support_paise)
      VALUES ('foreign-item', 'foreign-campus-drop', 'foreign-meal', 'foreign-branch', 'Foreign Meal', '1 bowl', 'VEG',
      '/meals/paneer.webp', 18000, 10900, 7800, 500, 400)`).run();
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
  await database.close();
}

function addDrop(db, { id, itemId, minimum, capacity, version, cutoff, pickupStart, pickupEnd, now }) {
  db.prepare(`INSERT INTO drops(id, branch_id, campus_id, point_id, restaurant_name, point_label,
    minimum_orders, capacity, cutoff_at_ms, pickup_start_at_ms, pickup_end_at_ms,
    status, version, terms_version, created_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, 'Campus Kitchen', 'Hostel Main Gate', ?, ?, ?, ?, ?, 'OPEN', ?, 'T1', ?, ?)`)
    .run(id, DEMO_ID_MAP.BRANCH_01, DEMO_ID_MAP.CAMPUS_001, DEMO_ID_MAP.GATE_01, minimum, capacity, cutoff, pickupStart, pickupEnd, version, now, now);
  db.prepare(`INSERT INTO drop_items(id, drop_id, meal_id, branch_id, name, portion, dietary, image,
    regular_total_paise, customer_paise, settlement_paise, tax_paise, support_paise)
    VALUES (?, ?, ?, ?, 'Paneer Rice Bowl', '1 regular bowl', 'VEG', '/meals/paneer.webp', 18200, 10900, 7800, 500, 400)`)
    .run(itemId, id, DEMO_ID_MAP.MEAL_001, DEMO_ID_MAP.BRANCH_01);
}

function addHold(db, { dropId, itemId, index, amount, now }) {
  const number = String(index).padStart(2, "0");
  const profileId = DEMO_ID_MAP[`STUDENT_${number}`];
  const quoteId = `${dropId}-quote-${number}`;
  const orderId = `${dropId}-order-${number}`;
  const paymentId = `${dropId}-payment-${number}`;
  db.prepare(`INSERT INTO price_quotes(id, profile_id, kind, meal_id, drop_id, item_id,
    food_paise, delivery_paise, fees_paise, tax_paise, discount_paise, total_paise,
    portion_snapshot, terms_version, comparable, expires_at_ms, created_at_ms)
    VALUES (?, ?, 'DROP', ?, ?, ?, ?, 0, 0, 0, 0, ?, '1 regular bowl', 'T1', 0, ?, ?)`)
    .run(quoteId, profileId, DEMO_ID_MAP.MEAL_001, dropId, itemId, amount, amount, Date.parse("2026-12-21T19:30:00+05:30"), now);
  db.prepare(`INSERT INTO orders(id, profile_id, drop_id, item_id, quote_id, amount_paise, status, payment_status,
    version, reserved_at_ms, created_at_ms, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, 'RESERVED', 'AUTHORISED', 1, ?, ?, ?)`)
    .run(orderId, profileId, dropId, itemId, quoteId, amount, now, now, now);
  db.prepare(`INSERT INTO payment_attempts(id, order_id, attempt_number, amount_paise, status, provider, authorised_at_ms)
    VALUES (?, ?, 1, ?, 'AUTHORISED', 'LOCAL_SIMULATOR', ?)`)
    .run(paymentId, orderId, amount, now);
  db.prepare(`INSERT INTO payment_events(id, payment_attempt_id, event_type, amount_paise, event_ref, occurred_at_ms)
    VALUES (?, ?, 'AUTHORISED', ?, ?, ?)`)
    .run(`${paymentId}-auth-event`, paymentId, amount, `${paymentId}:AUTHORISED`, now);
}

async function createSession(base, actorAlias) {
  const result = await request(base, "/api/v1/core/demo/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ actorAlias }),
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const setCookie = result.response.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  assert.match(cookie, /^campus_drops_demo_session=.+/);
  return { cookie, setCookie, session: result.body.data.session };
}

async function createDropQuote(base, cookie, dropId, itemId, idempotencyKey) {
  const result = await request(base, "/api/v1/core/quotes", {
    method: "POST",
    cookie,
    headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
    body: JSON.stringify({ kind: "DROP", dropId, itemId }),
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.data.kind, "DROP");
  return result.body.data;
}

async function request(base, path, options = {}) {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set("cookie", options.cookie);
  const response = await fetch(`${base}${path}`, { ...options, headers });
  let body;
  try { body = await response.json(); } catch { body = null; }
  return { status: response.status, body, response };
}

async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root,
    env: baseEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const server = { child, base: `http://127.0.0.1:${port}`, logs: "" };
  child.stdout.on("data", chunk => { server.logs = (server.logs + chunk.toString()).slice(-8000); });
  child.stderr.on("data", chunk => { server.logs = (server.logs + chunk.toString()).slice(-8000); });
  servers.push(server);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`next start exited ${child.exitCode}:\n${server.logs}`);
    try {
      const response = await fetch(`${server.base}/api/v1/core/me`);
      if (response.status === 401) return server;
    } catch { /* Wait for the production server to accept requests. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`next start did not become ready:\n${server.logs}`);
}

async function stopServer(server) {
  if (!server || server.child.exitCode !== null) return;
  server.child.kill("SIGTERM");
  await Promise.race([
    new Promise(resolve => server.child.once("exit", resolve)),
    new Promise(resolve => setTimeout(resolve, 5000)),
  ]);
  if (server.child.exitCode === null) server.child.kill("SIGKILL");
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function inspectDatabase() {
  const db = new DatabaseSync(dbPath, { enableForeignKeyConstraints: true });
  const result = db.prepare(`SELECT d.status, d.version, d.minimum_orders AS minimum, d.capacity,
    (SELECT count(*) FROM orders o WHERE o.drop_id = d.id AND o.status IN
      ('RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','COLLECTED','UNCLAIMED')) AS active,
    (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
      WHERE o.drop_id = d.id AND pa.status = 'AUTHORISED') AS held,
    (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
      WHERE o.drop_id = d.id AND pa.captured_at_ms IS NOT NULL) AS captured
    FROM drops d WHERE d.id = ?`).get(DEMO_ID_MAP.DROP_001);
  db.close();
  return { ...result };
}

function inspectDrop(dropId) {
  const db = new DatabaseSync(dbPath);
  const result = db.prepare(`SELECT d.status,
    (SELECT count(*) FROM orders o WHERE o.drop_id = d.id AND o.status IN
      ('RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','COLLECTED','UNCLAIMED')) AS active,
    (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
      WHERE o.drop_id = d.id AND pa.captured_at_ms IS NOT NULL) AS captured,
    (SELECT coalesce(sum(pe.amount_paise), 0) FROM payment_events pe JOIN payment_attempts pa ON pa.id = pe.payment_attempt_id
      JOIN orders o ON o.id = pa.order_id WHERE o.drop_id = d.id AND pe.event_type = 'RELEASED') AS released
    FROM drops d WHERE d.id = ?`).get(dropId);
  db.close();
  return result;
}

function captureEventEvidence() {
  const db = new DatabaseSync(dbPath);
  const evidence = db.prepare(`SELECT count(*) AS captureEventCount, coalesce(sum(pe.amount_paise), 0) AS captureEventPaise
    FROM payment_events pe JOIN payment_attempts pa ON pa.id = pe.payment_attempt_id
    JOIN orders o ON o.id = pa.order_id WHERE o.drop_id = ? AND pe.event_type = 'CAPTURED'`).get(DEMO_ID_MAP.DROP_001);
  db.close();
  return evidence;
}

function financialEvidence() {
  const db = new DatabaseSync(dbPath);
  const evidence = db.prepare(`SELECT
    (SELECT count(*) FROM orders WHERE drop_id = ? AND status IN
      ('RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','COLLECTED','UNCLAIMED')) AS active,
    (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
      WHERE o.drop_id = ? AND pa.status = 'AUTHORISED') AS heldPaise,
    (SELECT count(*) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
      WHERE o.drop_id = ? AND pa.captured_at_ms IS NOT NULL) AS capturedCount,
    (SELECT coalesce(sum(pe.amount_paise), 0) FROM payment_events pe JOIN payment_attempts pa ON pa.id = pe.payment_attempt_id
      JOIN orders o ON o.id = pa.order_id WHERE o.drop_id = ? AND pe.event_type = 'CAPTURED') AS grossPaise,
    (SELECT coalesce(sum(di.settlement_paise), 0) FROM orders o JOIN drop_items di ON di.drop_id = o.drop_id AND di.id = o.item_id
      WHERE o.drop_id = ? AND o.payment_status = 'CAPTURED') AS settlementPaise,
    (SELECT coalesce(sum(di.tax_paise), 0) FROM orders o JOIN drop_items di ON di.drop_id = o.drop_id AND di.id = o.item_id
      WHERE o.drop_id = ? AND o.payment_status = 'CAPTURED') AS taxPaise,
    (SELECT coalesce(sum(di.support_paise), 0) FROM orders o JOIN drop_items di ON di.drop_id = o.drop_id AND di.id = o.item_id
      WHERE o.drop_id = ? AND o.payment_status = 'CAPTURED') AS supportPaise`)
    .get(...Array(7).fill(DEMO_ID_MAP.DROP_001));
  db.close();
  return { ...evidence };
}

function report(check, evidence) {
  process.stdout.write(`${JSON.stringify({ check, evidence })}\n`);
}
