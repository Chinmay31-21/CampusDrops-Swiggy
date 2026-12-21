import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { CORE_SEED, DEMO_ID_MAP } from "../../fixtures/core/seed.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));

test("DROP_001 deterministic seed starts at nine held paneer reservations", () => {
  assert.equal(CORE_SEED.drop.id, DEMO_ID_MAP.DROP_001);
  assert.equal(CORE_SEED.drop.minimum, 10);
  assert.equal(CORE_SEED.drop.capacity, 10);
  assert.equal(CORE_SEED.drop.status, "OPEN");
  assert.equal(CORE_SEED.orders.length, 9);
  assert.equal(CORE_SEED.orders.reduce((sum, order) => sum + order.amountPaise, 0), 98100);
  assert.equal(CORE_SEED.paymentAttempts.filter(payment => payment.capturedAt !== null).length, 0);
  assert.equal(CORE_SEED.expectedAtSeed.heldPaise, 98100);
  assert.equal(CORE_SEED.expectedAfterTenthReservation.capturedPaise, 109000);
  assert.equal(CORE_SEED.tenthReservation.orderId, DEMO_ID_MAP.ORDER_10);
});

test("seeded IDs are unique UUIDs and all meal assets are approved local files", async () => {
  const ids = Object.values(DEMO_ID_MAP);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  for (const item of CORE_SEED.drop.items) {
    assert.equal(item.image.startsWith("/meals/"), true);
    await access(join(root, "public", "meals", basename(item.image)));
  }
});
