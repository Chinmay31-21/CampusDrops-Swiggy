/**
 * Member 03 live HTTP + shared SQLite end-to-end verification script.
 * Uses a temporary SQLite database outside the repository and starts a real
 * Next.js production server against it (requires `npm run build` first).
 *
 * Run with:
 *   node tests/ops/live-e2e.mjs
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 5059;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DROP_001 = "46e26b7f-58e6-5fcf-a1e0-1049a9b5c639";
const ITEM_001 = "1728026d-eb1f-5bf3-a19d-1534e0ce05dc";
const MEAL_001 = "22f01637-f6c3-5f90-b3fe-8d835e034666";
const CAMPUS_001 = "931725de-51cf-5da1-b1c2-fdb7b4d05dbf";
const GATE_01 = "962507f1-ba0d-5491-968a-7b66926a2e5b";
const ORDER_01 = "dedceb95-33fd-55c2-8621-fc6f0b734fc1";
const ORDER_10 = "2048f8bb-37c6-5c40-85df-b95e040d582c";

async function waitForServer(timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/v1/core/me`);
      if (res.status === 401 || res.status === 200) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server did not become ready on ${BASE_URL} within ${timeoutMs}ms`);
}

function startServer(dbPath) {
  const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)], {
    env: {
      ...process.env,
      CAMPUS_DROPS_DB_PATH: dbPath,
      ENABLE_DEMO_SESSIONS: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (d) => (logs += d.toString()));
  child.stderr.on("data", (d) => (logs += d.toString()));
  return { child, getLogs: () => logs };
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await new Promise((resolve) => child.once("exit", resolve));
}

async function createSession(actorAlias) {
  const res = await fetch(`${BASE_URL}/api/v1/core/demo/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ actorAlias }),
  });
  assert.equal(res.status, 200, `demo session failed for ${actorAlias}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, `missing Set-Cookie for ${actorAlias}`);
  return cookie;
}

async function jsonReq(path, { method = "GET", cookie, key, body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (key) headers["Idempotency-Key"] = key;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

const tempDir = mkdtempSync(join(tmpdir(), "campusdrops-m3-e2e-"));
const dbPath = join(tempDir, "core.sqlite");
let server;

try {
  // 1. Initialize shared SQLite DB (001_core.sql + 002_ops.sql + seed)
  process.env.CAMPUS_DROPS_DB_PATH = dbPath;
  const { SqliteDatabase } = await import("../../src/server/core/sqlite.mjs");
  const initDb = new SqliteDatabase(dbPath);
  const migrations = initDb.db
    .prepare("SELECT version FROM schema_migrations ORDER BY version")
    .all()
    .map((r) => r.version);
  assert.ok(migrations.includes("001_core.sql"));
  assert.ok(migrations.includes("002_ops.sql"));
  await initDb.close();
  console.log("PASS 1: Temporary DB initialized with 001_core.sql + 002_ops.sql");

  // 2. Start production server
  server = startServer(dbPath);
  await waitForServer();
  console.log(`PASS 2: Production Next.js server listening on ${BASE_URL}`);

  const adminCookie = await createSession("ADMIN_01");
  const student1Cookie = await createSession("STUDENT_01");
  const student10Cookie = await createSession("STUDENT_10");
  const kitchenCookie = await createSession("RESTAURANT_01");

  // 2b. Regression: render SSR /admin FIRST to warm the SSR module chunk, then verify
  // /api/v1/ops/* returns proper 401/403 (never 503 due to cross-chunk CoreError mismatch).
  const warmAdminNoCookie = await fetch(`${BASE_URL}/admin`);
  assert.equal(warmAdminNoCookie.status, 200);
  const warmAdminOk = await fetch(`${BASE_URL}/admin`, { headers: { cookie: adminCookie } });
  assert.equal(warmAdminOk.status, 200);

  // 3. RBAC checks on /api/v1/ops/dashboard and /api/v1/ops/proposals
  assert.equal((await jsonReq("/api/v1/ops/dashboard")).status, 401);
  assert.equal((await jsonReq("/api/v1/ops/dashboard", { cookie: student1Cookie })).status, 403);
  assert.equal((await jsonReq("/api/v1/ops/dashboard", { cookie: kitchenCookie })).status, 403);
  assert.equal((await jsonReq("/api/v1/ops/proposals", { cookie: student1Cookie })).status, 403);
  console.log("PASS 3: RBAC after SSR /admin denies unauthenticated (401), student (403), kitchen (403) — no 503");

  // 4. Initial DROP_001 state (9/10, ₹981 held, ₹0 captured)
  const initialDash = await jsonReq("/api/v1/ops/dashboard", { cookie: adminCookie });
  assert.equal(initialDash.status, 200);
  assert.equal(initialDash.json.data.summary.totalActiveCommitments, 9);
  assert.equal(initialDash.json.data.summary.totalHeldPaise, 98100);
  assert.equal(initialDash.json.data.summary.totalGrossPaise, 0);
  assert.equal(initialDash.json.data.drops[0].status, "OPEN");
  console.log("PASS 4: Initial dashboard shows DROP_001 OPEN, 9/10, ₹981 held, ₹0 captured");

  // 5. Tenth student reservation -> 10/10 LOCKED, ₹1,090 captured, ORDER_10
  const quoteRes = await jsonReq("/api/v1/core/quotes", {
    method: "POST",
    cookie: student10Cookie,
    key: "m3-e2e-quote-10",
    body: { kind: "DROP", dropId: DROP_001, itemId: ITEM_001 },
  });
  assert.equal(quoteRes.status, 200);
  const joinRes = await jsonReq(`/api/v1/core/drops/${DROP_001}/join`, {
    method: "POST",
    cookie: student10Cookie,
    key: "m3-e2e-join-10",
    body: {
      quoteId: quoteRes.json.data.quoteId,
      itemId: ITEM_001,
      acceptedTermsVersion: quoteRes.json.data.termsVersion,
    },
  });
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.json.data.order.id, ORDER_10);
  assert.equal(joinRes.json.data.drop.status, "LOCKED");

  const afterJoinDash = await jsonReq("/api/v1/ops/dashboard", { cookie: adminCookie });
  assert.equal(afterJoinDash.status, 200);
  assert.equal(afterJoinDash.json.data.summary.totalActiveCommitments, 10);
  assert.equal(afterJoinDash.json.data.summary.totalHeldPaise, 0);
  assert.equal(afterJoinDash.json.data.summary.totalGrossPaise, 109000);
  assert.equal(afterJoinDash.json.data.summary.totalCapturedCount, 10);
  assert.equal(afterJoinDash.json.data.summary.dataCompleteness, "PROVISIONAL_MISSING_COSTS");
  assert.equal(afterJoinDash.json.data.summary.estimatedContributionPaise, null);
  assert.equal(afterJoinDash.json.data.drops[0].status, "LOCKED");
  console.log("PASS 5: After 10th join: 10/10 LOCKED, ₹0 held, ₹1,090 captured, contribution PROVISIONAL (null), ORDER_10 persisted");

  // 6. Proposal lifecycle: submit -> changes requested -> resubmit -> approve & publishApprovedDrop
  const propRes = await jsonReq("/api/v1/ops/proposals", {
    method: "POST",
    cookie: kitchenCookie,
    key: "m3-e2e-prop-1",
    body: {
      campusId: CAMPUS_001,
      pointId: GATE_01,
      minimum: 10,
      capacity: 10,
      cutoffAt: "2026-12-22T19:30:00+05:30",
      pickupStartAt: "2026-12-22T20:00:00+05:30",
      pickupEndAt: "2026-12-22T20:15:00+05:30",
      items: [{ mealId: MEAL_001, portion: "1 regular bowl", customerPaise: 10900, settlementPaise: 7800 }],
    },
  });
  assert.equal(propRes.status, 201);
  assert.equal(propRes.json.data.estimatedTripCostPaise, null);
  const proposalId = propRes.json.data.proposalId;

  const chgRes = await jsonReq(`/api/v1/ops/proposals/${proposalId}/decision`, {
    method: "POST",
    cookie: adminCookie,
    key: "m3-e2e-prop-chg",
    body: { expectedVersion: 1, decision: "CHANGES_REQUESTED", reason: "Confirm portion size." },
  });
  assert.equal(chgRes.status, 200);
  assert.equal(chgRes.json.data.status, "CHANGES_REQUESTED");

  const resubRes = await jsonReq(`/api/v1/ops/proposals/${proposalId}/resubmit`, {
    method: "POST",
    cookie: kitchenCookie,
    key: "m3-e2e-prop-resub",
    body: {
      expectedVersion: 2,
      minimum: 10,
      capacity: 10,
      estimatedTripCostPaise: 12000,
      cutoffAt: "2026-12-22T19:30:00+05:30",
      pickupStartAt: "2026-12-22T20:00:00+05:30",
      pickupEndAt: "2026-12-22T20:15:00+05:30",
      items: [{ mealId: MEAL_001, portion: "1 regular bowl (350g)", customerPaise: 10900, settlementPaise: 7800 }],
    },
  });
  assert.equal(resubRes.status, 200);
  assert.equal(resubRes.json.data.revision, 2);
  assert.equal(resubRes.json.data.version, 3);

  const approveRes = await jsonReq(`/api/v1/ops/proposals/${proposalId}/decision`, {
    method: "POST",
    cookie: adminCookie,
    key: "m3-e2e-prop-approve",
    body: { expectedVersion: 3, decision: "APPROVED", reason: "Portion verified." },
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.json.data.status, "APPROVED");
  const publishedDropId = approveRes.json.data.publishedDropId;
  assert.ok(publishedDropId && publishedDropId !== DROP_001, "Expected new published drop distinct from DROP_001");

  // Verify approved drop appears in the shared core catalogue
  const coreDrops = await jsonReq("/api/v1/core/drops", { cookie: student1Cookie });
  assert.equal(coreDrops.status, 200);
  assert.ok(coreDrops.json.data.some((d) => d.id === publishedDropId), "Published drop must appear in GET /api/v1/core/drops");

  // Regression: M2 OpsPanel.tsx flat single-item proposal payload compatibility
  const flatPropRes = await jsonReq("/api/v1/ops/proposals", {
    method: "POST",
    cookie: kitchenCookie,
    key: "m3-e2e-prop-opspanel-flat",
    body: {
      mealId: MEAL_001,
      portion: "1 regular bowl",
      customerPaise: 10900,
      settlementPaise: 7800,
      minimum: 10,
      capacity: 15,
      notes: "Submitted from OpsPanel shorthand shape",
    },
  });
  assert.equal(flatPropRes.status, 201, "OpsPanel flat proposal payload must succeed");
  assert.equal(flatPropRes.json.data.estimatedTripCostPaise, null);
  console.log("PASS 6: Proposal lifecycle + core catalogue visibility + OpsPanel flat payload verified:", publishedDropId);

  // 7. Support tickets: student & kitchen isolated threads + ack/reply/resolve
  const sTicketRes = await jsonReq("/api/v1/ops/tickets", {
    method: "POST",
    cookie: student1Cookie,
    key: "m3-e2e-tkt-s1",
    body: { orderId: ORDER_01, type: "HOLD_QUERY", message: "When is my payment collected?" },
  });
  assert.equal(sTicketRes.status, 201);
  const sTicketId = sTicketRes.json.data.ticketId;

  const rTicketRes = await jsonReq("/api/v1/ops/tickets", {
    method: "POST",
    cookie: kitchenCookie,
    key: "m3-e2e-tkt-r1",
    body: { dropId: DROP_001, type: "DELAY", message: "Packing may take 10 extra minutes." },
  });
  assert.equal(rTicketRes.status, 201);
  const rTicketId = rTicketRes.json.data.ticketId;

  // Cross-role isolation (404)
  assert.equal((await jsonReq(`/api/v1/ops/tickets/${rTicketId}`, { cookie: student1Cookie })).status, 404);
  assert.equal((await jsonReq(`/api/v1/ops/tickets/${sTicketId}`, { cookie: kitchenCookie })).status, 404);

  // Admin acknowledge, reply, resolve student ticket
  const ackRes = await jsonReq(`/api/v1/ops/tickets/${sTicketId}`, {
    method: "PATCH",
    cookie: adminCookie,
    key: "m3-e2e-tkt-ack",
    body: { status: "ACKNOWLEDGED", expectedVersion: 1 },
  });
  assert.equal(ackRes.status, 200);
  const replyRes = await jsonReq(`/api/v1/ops/tickets/${sTicketId}/messages`, {
    method: "POST",
    cookie: adminCookie,
    key: "m3-e2e-tkt-reply",
    body: { message: "Your hold captures only at the 10-order minimum.", expectedVersion: 2 },
  });
  assert.equal(replyRes.status, 201);
  const resolveRes = await jsonReq(`/api/v1/ops/tickets/${sTicketId}`, {
    method: "PATCH",
    cookie: adminCookie,
    key: "m3-e2e-tkt-resolve",
    body: { status: "RESOLVED", expectedVersion: 3, resolution: "Payment timing explained." },
  });
  assert.equal(resolveRes.status, 200);
  assert.equal(resolveRes.json.data.status, "RESOLVED");
  console.log("PASS 7: Isolated student & kitchen tickets, cross-thread 404, ack/reply/resolve verified");

  // 8. Live SSR /admin HTML smoke check
  const adminHtmlRes = await fetch(`${BASE_URL}/admin`, { headers: { cookie: adminCookie } });
  const adminHtml = await adminHtmlRes.text();
  assert.equal(adminHtmlRes.status, 200);
  assert.ok(adminHtml.includes("Campus Drops / Operations"));
  assert.ok(adminHtml.includes("LOCKED"));
  console.log("PASS 8: SSR /admin rendered 200 OK with live LOCKED state");

  // 9. Restart server against same DB and verify persistence
  await stopServer(server.child);
  server = startServer(dbPath);
  await waitForServer();
  const restartedDash = await jsonReq("/api/v1/ops/dashboard", { cookie: adminCookie });
  assert.equal(restartedDash.status, 200);
  assert.equal(restartedDash.json.data.drops.length, 2);
  assert.equal(restartedDash.json.data.summary.totalGrossPaise, 109000);
  assert.equal(restartedDash.json.data.proposals[0].status, "APPROVED");
  assert.equal(restartedDash.json.data.tickets.find((t) => t.ticketId === sTicketId).status, "RESOLVED");
  console.log("PASS 9: Persistence verified across full server restart (2 drops, ₹1,090 gross, proposal APPROVED, ticket RESOLVED)");

  console.log("\nALL 9/9 M3 LIVE E2E CHECKS PASSED!");
} catch (err) {
  console.error("E2E FAILURE:", err);
  if (server) console.error("SERVER LOGS:\n", server.getLogs());
  process.exitCode = 1;
} finally {
  if (server) await stopServer(server.child);
  rmSync(tempDir, { recursive: true, force: true });
}
