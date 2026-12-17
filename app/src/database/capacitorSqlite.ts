import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from "@capacitor-community/sqlite";
import { RawExecutor, SerialDb, SqlParams } from "./db";

export const DB_NAME = "smartmanager_loyalty";
export const DEMO_DB_NAME = "smartmanager_loyalty_demo";

class CapRaw implements RawExecutor {
  constructor(private readonly conn: SQLiteDBConnection) {}
  async rawRun(sql: string, params: SqlParams) {
    const res = await this.conn.run(sql, params, false, "no");
    return res.changes?.changes ?? 0;
  }
  async rawAll(sql: string, params: SqlParams) {
    const res = await this.conn.query(sql, params);
    return (res.values ?? []) as Record<string, unknown>[];
  }
  async begin() {
    await this.conn.beginTransaction();
  }
  async commit() {
    await this.conn.commitTransaction();
  }
  async rollback() {
    await this.conn.rollbackTransaction();
  }
}

/** Open the native (Android/iOS) SQLite database through @capacitor-community/sqlite. */
export async function openCapacitorDb(dbName: string = DB_NAME): Promise<SerialDb> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  const consistent = (await sqlite.checkConnectionsConsistency()).result;
  const isConn = (await sqlite.isConnection(dbName, false)).result;
  const conn: SQLiteDBConnection =
    consistent && isConn
      ? await sqlite.retrieveConnection(dbName, false)
      : await sqlite.createConnection(dbName, false, "no-encryption", 1, false);
  await conn.open();
  await conn.execute("PRAGMA foreign_keys = ON;", false);
  return new SerialDb(new CapRaw(conn));
}
