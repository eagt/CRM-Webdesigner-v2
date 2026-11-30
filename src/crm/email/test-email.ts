import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { getOrganisationSettings } from "../organisation-settings-repository";
import { drainOutbox, type DrainResult } from "./outbox";
import { senderFromEnv } from "./registry";
import { renderTestEmail } from "./templates";

type Db = SupabaseClient<Database>;

export type TestEmailOutcome =
  | { status: "off" }
  | { status: "invalid" }
  | { status: "no_sender" }
  | { status: "no_address" }
  | { status: "sent"; drained: DrainResult }
  | { status: "failed"; drained: DrainResult; detail?: string };

const NONE: DrainResult = { sent: 0, retry: 0, failed: 0 };

/**
 * Send one test email to `to` through the configured adapter, then drain the
 * outbox once so retries are flushed. The test message itself never enters
 * the outbox. Never throws; nothing in the result holds a secret or a raw
 * provider error.
 */
export async function sendTestEmail(
  db: Db,
  organisationId: string,
  to: string | null,
  env: Record<string, string | undefined> = process.env,
): Promise<TestEmailOutcome> {
  const config = senderFromEnv(env);
  if (!config.ok) return { status: config.reason };
  if (!to) return { status: "no_address" };
  try {
    const settings = await getOrganisationSettings(db, organisationId);
    if (!settings.emailSenderAddress) return { status: "no_sender" };
    const rendered = renderTestEmail({
      agencyName: settings.agencyName,
      logoUrl: null,
      supportEmail: settings.supportEmail,
    });
    const result = await config.sender.send({
      from: {
        name: settings.emailSenderName ?? settings.agencyName,
        address: settings.emailSenderAddress,
      },
      to,
      ...rendered,
    });
    const drained = await drainOutbox(db, config.sender).catch(() => NONE);
    if (result.ok) return { status: "sent", drained };
    // Adapters give only a code and a status ("SMTP EAUTH 535"); anything
    // else is dropped rather than shown.
    const detail = /^SMTP [A-Za-z0-9 ]{1,40}$/.test(result.error)
      ? result.error
      : undefined;
    return { status: "failed", drained, detail };
  } catch {
    return { status: "failed", drained: NONE };
  }
}
