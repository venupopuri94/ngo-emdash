import pg from "pg";

const { Pool } = pg;

const POOL_KEY = Symbol.for("ngo-blog:pg-pool");
const globalStore = globalThis as Record<symbol, pg.Pool | undefined>;

export function getPool(): pg.Pool {
  if (!globalStore[POOL_KEY]) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not configured.");
    }
    globalStore[POOL_KEY] = new Pool({ connectionString, max: 5 });
  }
  return globalStore[POOL_KEY];
}
