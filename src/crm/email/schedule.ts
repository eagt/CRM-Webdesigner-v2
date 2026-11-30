import { after } from "next/server";
import { createServiceClient } from "../auth/service-client";
import { notify, type NotificationSource } from "./notify";

/**
 * Send the notification for a saved review step or comment AFTER the response
 * has gone, so the person's request never waits for a mail server (Next's
 * `after`). Outside a request (a script, a test) `after` is not available and
 * the work is started and not awaited. Never throws, never blocks.
 */
export function notifyAfterResponse(source: NotificationSource): void {
  const run = async () => {
    const db = createServiceClient();
    if (db) await notify(db, source);
  };
  try {
    after(run);
  } catch {
    void run().catch(() => undefined);
  }
}
