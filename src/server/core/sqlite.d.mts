import type { CoreTransaction, DatabasePort, SqlValue } from "./ports";
import { coreTransactionBrand } from "./transaction-brand";

export class SqliteTransaction implements CoreTransaction {
  readonly [coreTransactionBrand]: true;
  get<T extends Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | undefined;
  all<T extends Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[];
  run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  exec(sql: string): void;
}

export class SqliteDatabase implements DatabasePort<SqliteTransaction> {
  readonly filename: string;
  constructor(filename?: string);
  read<T>(work: (tx: SqliteTransaction) => Promise<T>): Promise<T>;
  transaction<T>(work: (tx: SqliteTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function getCoreDatabasePath(): string;
export function getCoreDatabase(): SqliteDatabase;
