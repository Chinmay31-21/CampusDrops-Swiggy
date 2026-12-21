import { getCoreDatabase, getCoreDatabasePath } from "../src/server/core/sqlite.mjs";

const command = process.argv[2] ?? "init";
if (command !== "init" && command !== "status") {
  process.stderr.write("Usage: node scripts/core-db.mjs [init|status]\n");
  process.exitCode = 2;
} else {
  const database = getCoreDatabase();
  const drop = database.db.prepare(
    `SELECT d.id, d.status, d.version, d.minimum_orders, d.capacity,
            (SELECT count(*) FROM orders o WHERE o.drop_id = d.id AND o.status IN
              ('RESERVED','CONFIRMED','PREPARING','IN_TRANSIT','READY','COLLECTED','UNCLAIMED')) AS active_count,
            (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
              WHERE o.drop_id = d.id AND pa.status = 'AUTHORISED') AS held_paise,
            (SELECT coalesce(sum(pa.amount_paise), 0) FROM payment_attempts pa JOIN orders o ON o.id = pa.order_id
              WHERE o.drop_id = d.id AND pa.captured_at_ms IS NOT NULL) AS captured_paise
     FROM drops d WHERE d.id = (SELECT id FROM drops ORDER BY created_at_ms, id LIMIT 1)`,
  ).get();
  const migrations = database.db.prepare("SELECT version, sha256 FROM schema_migrations ORDER BY version").all();
  process.stdout.write(`${JSON.stringify({ command, databasePath: getCoreDatabasePath(), migrations, drop }, null, 2)}\n`);
  await database.close();
}
