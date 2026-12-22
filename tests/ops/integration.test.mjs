/**
 * Member 03 end-to-end integration test against the shared SQLite database.
 * Requires Node 24.x (built-in `node:sqlite`).
 *
 * Run with:
 *   node --test tests/ops/integration.test.mjs
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let sqliteAvailable = true;
try {
  await import("node:sqlite");
} catch {
  sqliteAvailable = false;
}

describe("M3 shared SQLite 001+002 migration & seed integration", { skip: !sqliteAvailable }, () => {
  it("applies 001_core.sql and 002_ops.sql and preserves DROP_001 at 9/10, ₹981 held, ₹0 captured", async () => {
    const dir = mkdtempSync(join(tmpdir(), "campusdrops-m3-"));
    const dbPath = join(dir, "core.sqlite");
    try {
      const { SqliteDatabase } = await import("../../src/server/core/sqlite.mjs");
      const db = new SqliteDatabase(dbPath);
      const migrations = db.db
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all()
        .map((r) => r.version);
      assert.ok(migrations.includes("001_core.sql"));
      assert.ok(migrations.includes("002_ops.sql"));

      const tables = db.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ops_%' ORDER BY name")
        .all()
        .map((r) => r.name);
      assert.deepEqual(tables, [
        "ops_decisions",
        "ops_events",
        "ops_messages",
        "ops_proposal_items",
        "ops_proposals",
        "ops_tickets",
      ]);

      const drop = db.db
        .prepare(
          `SELECT d.status,
                  (SELECT count(*) FROM orders o WHERE o.drop_id = d.id AND o.status IN
                    ('RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','COLLECTED','UNCLAIMED')) AS active_count,
                  (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
                    WHERE o.drop_id = d.id AND pa.status = 'AUTHORISED') AS held_paise,
                  (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
                    WHERE o.drop_id = d.id AND pa.captured_at_ms IS NOT NULL) AS captured_paise
           FROM drops d LIMIT 1`,
        )
        .get();

      assert.equal(drop.status, "OPEN");
      assert.equal(drop.active_count, 9);
      assert.equal(drop.held_paise, 98100);
      assert.equal(drop.captured_paise, 0);

      await db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
