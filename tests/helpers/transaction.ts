import type { Client } from "pg";
import { withPg } from "./supabase";

/**
 * Run `fn` inside a transaction that is always rolled back, so a test that
 * writes to a real table leaves nothing behind (some rows, like
 * `site_versions`, can never be deleted).
 */
export async function inRolledBackTx<T>(
  fn: (db: Client) => Promise<T>,
): Promise<T> {
  return withPg(async (db) => {
    await db.query("begin");
    try {
      return await fn(db);
    } finally {
      await db.query("rollback");
    }
  });
}

/**
 * Run a statement that must fail, in a savepoint so the failure does not abort
 * the surrounding transaction. Returns the error (`code` is the SQLSTATE).
 */
export async function failure(
  db: Client,
  text: string,
  params: unknown[] = [],
) {
  await db.query("savepoint s");
  try {
    await db.query(text, params);
  } catch (error) {
    await db.query("rollback to savepoint s");
    return error as { code?: string; message: string };
  }
  await db.query("release savepoint s");
  throw new Error(`Expected the statement to fail: ${text}`);
}
