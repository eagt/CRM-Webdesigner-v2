import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { EmailSender } from "./types";
import type { NotificationKind } from "./templates";

/**
 * The email outbox (P6.5), `email_outbox` (migration
 * `20261130120000_email_outbox.sql`). A notification is written as a finished
 * row (`enqueueEmail`), and a worker (`drainOutbox`) sends the due rows later
 * and records the result, so a user's request never waits for a mail server and
 * a failed send is retried with growing pauses until `MAX_ATTEMPTS`.
 *
 * Server only: the table is reachable by `service_role` alone. Nothing here
 * throws for an operational failure; the counts tell what happened.
 */

type Db = SupabaseClient<Database>;

export const MAX_ATTEMPTS = 5;
/** How long a claimed row is left alone before another worker may take it. */
export const LEASE_SECONDS = 600;
export const DRAIN_BATCH = 20;
/** The most rows one drain call handles, so a call has a bound. */
export const DRAIN_MAX_ROUNDS = 5;

/** Seconds to wait after the `attempts`-th failed try: 1, 2, 4, 8 minutes, at most an hour. */
export function backoffSeconds(attempts: number): number {
  const n = Math.max(1, Math.floor(attempts));
  return Math.min(60 * 2 ** (n - 1), 3600);
}

export interface OutboxEmail {
  organisationId: string;
  projectId: string;
  kind: NotificationKind;
  /** The review step or comment that caused it. */
  sourceId: string;
  recipientUserId: string;
  from: { name: string; address: string };
  subject: string;
  html: string;
  text: string;
}

/**
 * Queue one email. The same (source, recipient, kind) is queued once: a
 * repeat is ignored, so a retried request cannot send twice. Returns whether
 * a row was written.
 */
export async function enqueueEmail(
  db: Db,
  email: OutboxEmail,
): Promise<boolean> {
  const { data, error } = await db
    .from("email_outbox")
    .upsert(
      {
        organisation_id: email.organisationId,
        project_id: email.projectId,
        kind: email.kind,
        source_id: email.sourceId,
        recipient_user_id: email.recipientUserId,
        from_name: email.from.name,
        from_address: email.from.address,
        subject: email.subject,
        html: email.html,
        text_body: email.text,
      },
      {
        onConflict: "source_id,recipient_user_id,kind",
        ignoreDuplicates: true,
      },
    )
    .select("id");
  if (error) return false;
  return (data?.length ?? 0) > 0;
}

export interface DrainResult {
  sent: number;
  retry: number;
  failed: number;
}

function clip(text: string): string {
  return text.length > 480 ? `${text.slice(0, 479)}…` : text;
}

/** The address of a person, read from Auth when the message is sent. */
async function addressOf(db: Db, userId: string): Promise<string | null> {
  try {
    const { data, error } = await db.auth.admin.getUserById(userId);
    if (error) return null;
    return data.user?.email ?? null;
  } catch {
    return null;
  }
}

/**
 * Send the rows that are due. Each is handled on its own: one bad row does not
 * stop the others. A row whose person has no address (erased, or never had
 * one) is closed as `failed`; a retryable failure goes back to `pending` with
 * the next pause, or closes as `failed` when the attempts are used up.
 */
export async function drainOutbox(
  db: Db,
  sender: EmailSender,
  options: { now?: () => Date } = {},
): Promise<DrainResult> {
  const now = options.now ?? (() => new Date());
  const result: DrainResult = { sent: 0, retry: 0, failed: 0 };

  for (let round = 0; round < DRAIN_MAX_ROUNDS; round += 1) {
    const claimed = await db.rpc("claim_email_outbox", {
      batch_size: DRAIN_BATCH,
      max_attempts: MAX_ATTEMPTS,
      lease_seconds: LEASE_SECONDS,
    });
    if (claimed.error || !claimed.data || claimed.data.length === 0) break;

    for (const row of claimed.data) {
      const settle = (
        patch: Database["public"]["Tables"]["email_outbox"]["Update"],
      ) =>
        db
          .from("email_outbox")
          .update(patch)
          .eq("id", row.id)
          .eq("status", "sending");

      const to = await addressOf(db, row.recipient_user_id);
      if (!to) {
        await settle({
          status: "failed",
          last_error: "recipient has no address",
        });
        result.failed += 1;
        continue;
      }
      const sent = await sender.send({
        from: { name: row.from_name, address: row.from_address },
        to,
        subject: row.subject,
        html: row.html,
        text: row.text_body,
      });
      if (sent.ok) {
        await settle({
          status: "sent",
          sent_at: now().toISOString(),
          provider_message_id: sent.messageId ? clip(sent.messageId) : null,
          last_error: null,
        });
        result.sent += 1;
      } else if (sent.retryable && row.attempts < MAX_ATTEMPTS) {
        await settle({
          status: "pending",
          last_error: clip(sent.error),
          next_attempt_at: new Date(
            now().getTime() + backoffSeconds(row.attempts) * 1000,
          ).toISOString(),
        });
        result.retry += 1;
      } else {
        await settle({ status: "failed", last_error: clip(sent.error) });
        result.failed += 1;
      }
    }
    if (claimed.data.length < DRAIN_BATCH) break;
  }
  return result;
}
