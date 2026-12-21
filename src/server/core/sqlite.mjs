import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { seedCoreDatabase } from "./seed-db.mjs";
import { coreTransactionBrand } from "./transaction-brand.ts";

export class SqliteTransaction {
  [coreTransactionBrand] = true;
  active = true;

  constructor(db) {
    this.db = db;
  }

  get(sql, ...params) {
    this.assertActive();
    return this.db.prepare(sql).get(...params);
  }

  all(sql, ...params) {
    this.assertActive();
    return this.db.prepare(sql).all(...params);
  }

  run(sql, ...params) {
    this.assertActive();
    const result = this.db.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
  }

  exec(sql) {
    this.assertActive();
    this.db.exec(sql);
  }

  finish() {
    this.active = false;
  }

  assertActive() {
    if (!this.active) throw new Error("SQLite transaction handle used after completion");
  }
}

export class SqliteDatabase {
  tail = Promise.resolve();
  closed = false;

  constructor(filename = getCoreDatabasePath()) {
    this.filename = filename === ":memory:" ? filename : resolve(/*turbopackIgnore: true*/ filename);
    if (this.filename !== ":memory:") mkdirSync(dirname(this.filename), { recursive: true });
    this.db = new DatabaseSync(this.filename, { timeout: 5000, enableForeignKeyConstraints: true });
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
    this.applyMigrations();
    this.applySeed();
    if (this.filename !== ":memory:") {
      for (const file of [this.filename, `${this.filename}-wal`, `${this.filename}-shm`]) {
        if (existsSync(/*turbopackIgnore: true*/ file)) chmodSync(file, 0o600);
      }
    }
  }

  read(work) {
    return this.enqueue(() => this.inTransaction("BEGIN", work));
  }

  transaction(work) {
    return this.enqueue(() => this.inTransaction("BEGIN IMMEDIATE", work));
  }

  async close() {
    if (this.closed) return;
    await this.tail;
    this.db.close();
    this.closed = true;
  }

  enqueue(task) {
    if (this.closed) return Promise.reject(new Error("SQLite database is closed"));
    const result = this.tail.then(task, task);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async inTransaction(begin, work) {
    this.db.exec(begin);
    const tx = new SqliteTransaction(this.db);
    try {
      const result = await work(tx);
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    } finally {
      tx.finish();
    }
  }

  applyMigrations() {
    this.db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      applied_at_ms INTEGER NOT NULL
    ) STRICT`);
    const migrationDirectory = join(process.cwd(), "src", "server", "core", "migrations");
    const files = readdirSync(migrationDirectory)
      .filter(file => /^\d{3}_[a-z0-9_]+\.sql$/.test(file))
      .sort();

    for (const file of files) {
      const source = readFileSync(join(migrationDirectory, file), "utf8");
      const checksum = createHash("sha256").update(source).digest("hex");
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const applied = this.db.prepare("SELECT sha256 FROM schema_migrations WHERE version = ?").get(file);
        if (applied) {
          if (applied.sha256 !== checksum) throw new Error(`Applied migration changed: ${file}`);
          this.db.exec("COMMIT");
          continue;
        }
        this.db.exec(source);
        this.db.prepare("INSERT INTO schema_migrations(version, sha256, applied_at_ms) VALUES (?, ?, ?)")
          .run(file, checksum, Date.now());
        this.db.exec("COMMIT");
      } catch (error) {
        if (this.db.isTransaction) this.db.exec("ROLLBACK");
        throw error;
      }
    }
  }

  applySeed() {
    this.db.exec("BEGIN IMMEDIATE");
    const tx = new SqliteTransaction(this.db);
    try {
      seedCoreDatabase(tx);
      this.db.exec("COMMIT");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    } finally {
      tx.finish();
    }
  }
}

export function getCoreDatabasePath() {
  const configured = process.env.CAMPUS_DROPS_DB_PATH;
  if (configured) return resolve(configured);
  const base = process.platform === "win32"
    ? process.env.LOCALAPPDATA ?? homedir()
    : process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share");
  return join(base, "campus-drops-swiggy", "core.sqlite");
}

export function getCoreDatabase() {
  globalThis.__campusDropsSqlite ??= new SqliteDatabase();
  return globalThis.__campusDropsSqlite;
}
