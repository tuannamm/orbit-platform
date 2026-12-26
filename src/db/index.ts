import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { formatLogError } from "../lib/tasks.ts";
import * as schema from "./schema.ts";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on("error", (error) => {
  console.error(formatLogError("db.pool", error));
});

export const db = drizzle({ client: pool, schema });

// Next logs uncaught errors including their causes. Drizzle includes SQL parameters in both.
export function redactFailure(error: unknown): never {
  throw new Error(formatLogError("server", error));
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function accountWrite<T>(userId: string, write: (tx: Tx) => Promise<T>) {
  return db.transaction(async tx => {
    await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, userId)).for("update");
    return write(tx);
  });
}
